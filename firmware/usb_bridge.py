"""USB link: relay boards plugged in by USB to the RehabSense server.

Use this when the boards cannot reach the computer over Wi-Fi (for example a
5 GHz-only phone hotspot: the ESP32 radio is 2.4 GHz only). Flash the
firmware with RS_USB_LINK 1, plug the boards into the computer and run:

    python firmware/usb_bridge.py /dev/cu.usbserial-0001 /dev/cu.usbserial-7

Each board gets its own WebSocket to ws://127.0.0.1:8000/ws/ingest/v2/auto,
exactly like a board on Wi-Fi with SESSION_ID 0, so it joins the session
started for its leg. Serial protocol (one line each):
    board -> bridge   "@J{json}"  a frame for the server
                      "@READY"    booted / answering @PING
                      "@CLOSE"    please close the socket (session over)
                      anything else: a log line (printed with the port name)
    bridge -> board   "@PING", "@CONNECTED", "@DISCONNECTED", "{json}" from the server
"""

import argparse
import asyncio
import os
import threading
import time

import serial  # pyserial
import websockets

# The firmware runs its USB serial at 921600. RS_BRIDGE_BAUD exists only for the
# self-test, whose pseudo-terminals cannot take that non-standard speed.
BAUD = int(os.environ.get("RS_BRIDGE_BAUD", "921600"))
RETRY_S = 3.0


class Board:
    def __init__(self, port: str, server: str):
        self.port, self.server = port, server
        self.name = port.rsplit("/", 1)[-1]
        self.ser = serial.Serial()
        self.ser.port, self.ser.baudrate, self.ser.timeout = port, BAUD, 0.2
        self.ser.dtr = False  # do not hold the board in reset
        self.ser.rts = False
        self.ser.open()
        self.lines: asyncio.Queue = asyncio.Queue()
        self.loop = asyncio.get_running_loop()
        self.lock = threading.Lock()
        threading.Thread(target=self._reader, daemon=True).start()

    def log(self, text: str) -> None:
        print(f"[{time.strftime('%H:%M:%S')} {self.name}] {text}", flush=True)

    def _reader(self) -> None:
        buf = b""
        while True:
            try:
                chunk = self.ser.read(4096)
            except serial.SerialException as exc:
                self.loop.call_soon_threadsafe(self.lines.put_nowait, f"@GONE {exc}")
                return
            if not chunk:
                continue
            buf += chunk
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                line = raw.decode("utf-8", "replace").strip("\r")
                self.loop.call_soon_threadsafe(self.lines.put_nowait, line)

    def write(self, text: str) -> None:
        with self.lock:
            try:
                self.ser.write((text + "\n").encode())
            except (serial.SerialException, OSError) as exc:
                # The board was unplugged. Exit; bridge_watch starts a fresh
                # relay when it is plugged back in.
                self.log(f"USB unplugged ({exc}); relay stops")
                os._exit(1)

    async def wait_ready(self) -> None:
        """Until the board answers (it also says @READY by itself after a reset)."""
        while True:
            self.write("@PING")
            try:
                while True:
                    line = await asyncio.wait_for(self.lines.get(), timeout=1.0)
                    if line == "@READY":
                        return
                    if line and not line.startswith("@J"):
                        self.log(line)
            except asyncio.TimeoutError:
                continue

    async def settle(self) -> None:
        """Drop extra @READY answers to earlier pings before connecting."""
        await asyncio.sleep(0.6)
        while not self.lines.empty():
            line = self.lines.get_nowait()
            if line and not line.startswith("@"):
                self.log(line)

    async def run(self) -> None:
        await self.wait_ready()
        await self.settle()
        self.log("board ready")
        while True:
            reset = await self.session()
            self.write("@DISCONNECTED")
            if reset:
                await self.settle()
                self.log("board ready again")
            else:
                await asyncio.sleep(RETRY_S)

    async def session(self) -> bool:
        """One server connection. True if the board reset meanwhile."""
        try:
            async with websockets.connect(self.server, max_size=2**22, ping_interval=20) as ws:
                self.write("@CONNECTED")

                async def to_board():
                    async for msg in ws:
                        self.write(msg if isinstance(msg, str) else msg.decode())
                        if '"error"' in msg:
                            self.log(f"server: {msg[:160]}")
                        elif '"hello_ack"' in msg:
                            self.log("joined: " + msg[:160])

                down = asyncio.create_task(to_board())
                try:
                    while not down.done():
                        try:
                            line = await asyncio.wait_for(self.lines.get(), timeout=0.5)
                        except asyncio.TimeoutError:
                            continue
                        if line.startswith("@J"):
                            await ws.send(line[2:])
                        elif line == "@READY":
                            self.log("board reset: reconnecting")
                            return True
                        elif line == "@CLOSE":
                            return False
                        elif line.startswith("@GONE"):
                            self.log("USB unplugged: " + line)
                            raise SystemExit(1)
                        elif line:
                            self.log(line)
                    return False
                finally:
                    down.cancel()
        except (OSError, websockets.WebSocketException) as exc:
            self.log(f"server not reachable ({exc}); retrying")
            return False


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("ports", nargs="+")
    ap.add_argument("--server", default="ws://127.0.0.1:8000/ws/ingest/v2/auto")
    args = ap.parse_args()
    boards = [Board(p, args.server) for p in args.ports]
    await asyncio.gather(*(b.run() for b in boards))


if __name__ == "__main__":
    asyncio.run(main())
