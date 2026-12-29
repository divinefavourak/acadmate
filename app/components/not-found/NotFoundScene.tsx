"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The 404 artwork. A flat "404" is in the HTML from the start; the 3D version
 * loads after it and fades in. The flat one stays when WebGL isn't available,
 * the download fails, or the visitor has data saving on (three.js is the
 * heaviest thing here, and only this page loads it).
 */
export function NotFoundScene({ className = "" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!canvas || connection?.saveData) return;

    let cancelled = false;
    let unmount: (() => void) | undefined;
    import("./scene")
      .then(({ mountScene }) => {
        if (cancelled) return;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        unmount = mountScene(canvas, { still });
        setReady(true);
      })
      .catch(() => {
        // The flat 404 is already on screen.
      });

    return () => {
      cancelled = true;
      unmount?.();
    };
  }, []);

  return (
    <div aria-hidden className={`relative select-none ${className}`}>
      <span
        className={`absolute inset-0 flex items-center justify-center bg-[linear-gradient(100deg,#1a91f0,#eef7ff_50%,#34d29b)] bg-clip-text font-display text-[clamp(8rem,34vw,17rem)] font-extrabold leading-none tracking-tight text-transparent transition-opacity duration-500 ${ready ? "opacity-0" : ""}`}
      >
        404
      </span>
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full transition-opacity duration-500 ${ready ? "" : "opacity-0"}`}
      />
    </div>
  );
}
