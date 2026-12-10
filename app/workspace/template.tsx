"use client";

/**
 * Next re-mounts a template on every navigation inside /workspace, so the
 * enter animation runs once per page change: the page swings up out of depth
 * while two strips of kinesiology tape sweep across (styles: .kx-* in
 * globals.css). Respects reduced motion.
 */
export default function WorkspaceTemplate({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="kx-wipe" aria-hidden="true">
        <i />
        <i />
      </div>
      <div className="kx-page">{children}</div>
    </>
  );
}
