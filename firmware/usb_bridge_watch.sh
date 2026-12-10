#!/bin/zsh
# Keep one USB relay (firmware/usb_bridge.py) per plugged-in board.
# Every 3 s, any board port without its own relay gets one, so a board that is
# unplugged and plugged back in reconnects by itself and the other board's
# relay is never touched. Run from the repository root:
#   nohup firmware/usb_bridge_watch.sh >> /tmp/rehabsense_usb.log 2>&1 &
cd "$(dirname "$0")/.."
while true; do
  for P in $(ls /dev/cu.* 2>/dev/null | grep -iE 'usbserial|wchusb|SLAB'); do
    if ! pgrep -f "usb_bridge.py $P\$" > /dev/null; then
      echo "[$(date +%H:%M:%S)] starting relay for $P"
      nohup backend/.venv/bin/python -u firmware/usb_bridge.py "$P" >> /tmp/rehabsense_usb.log 2>&1 &
    fi
  done
  sleep 3
done
