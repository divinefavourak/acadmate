"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { ObjectName } from "./objects";
import type { Stage } from "./stage";
import { createTrail, type Trail } from "./trail";

type Connection = { saveData?: boolean; effectiveType?: string };

/** 2G, data saving, weak phones and reduced motion keep the still pictures. 3G is common here, so it gets the 3D. */
function wantsLive3D(): boolean {
  const { connection, deviceMemory } = navigator as Navigator & { connection?: Connection; deviceMemory?: number };
  if (connection?.saveData || connection?.effectiveType?.includes("2g")) return false;
  if (deviceMemory !== undefined && deviceMemory <= 2) return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const StageContext = createContext<{ live: boolean; press: Stage["press"] }>({ live: false, press: () => {} });
export const useStage = () => useContext(StageContext);

/**
 * Runs the 3D layer over whatever it wraps (stage.ts), and the pencil line down
 * the page if anything inside asks for one (trail.ts). Content that the line
 * should pass behind needs `relative z-[2]`.
 *
 * The HTML carries small pictures of every object (public/3d/), so there is
 * something to see at once; three.js loads when the page is idle and swaps in
 * the live versions.
 */
export function StageProvider({ className, children }: { className?: string; children: React.ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const trailRef = useRef<Trail | null>(null);
  const lineRef = useRef<SVGSVGElement>(null);
  const pencilRef = useRef<HTMLImageElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!rootRef.current || !lineRef.current || !pencilRef.current) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const trail = createTrail(rootRef.current, lineRef.current, pencilRef.current, still);
    trailRef.current = trail;
    if (trail) pencilRef.current.hidden = false;
    return () => {
      trail?.dispose();
      trailRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!wantsLive3D()) return;
    // Nothing to show, as on the sign-in pages on a phone: don't download three.js.
    const objects = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-object]") ?? [])];
    if (!objects.some((element) => element.offsetWidth > 0)) return;
    let cancelled = false;
    const start = () => {
      import("./stage")
        .then(({ mountStage }) => {
          if (cancelled || !canvasRef.current || !rootRef.current) return;
          stageRef.current = mountStage(canvasRef.current, rootRef.current, trailRef.current, () => {
            // Too slow on this device: back to the pictures for good.
            stageRef.current?.dispose();
            stageRef.current = null;
            setLive(false);
          });
          setLive(true);
        })
        .catch((error: unknown) => {
          // No WebGL, or the download failed: the pictures are already there.
          console.warn("3D layer not started:", error);
        });
    };
    // Safari has no requestIdleCallback.
    const hasIdle = typeof window.requestIdleCallback === "function";
    const id = hasIdle ? window.requestIdleCallback(start, { timeout: 2500 }) : window.setTimeout(start, 600);
    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(id);
      else window.clearTimeout(id);
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, []);

  const press = useCallback<Stage["press"]>((label, correct) => stageRef.current?.press(label, correct), []);

  return (
    <StageContext value={{ live, press }}>
      <div ref={rootRef} className={className}>
        <svg ref={lineRef} aria-hidden className="pointer-events-none absolute inset-0 z-[1] h-full w-full overflow-hidden" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {children}
        {/* The flat pencil, until the 3D one takes over. */}
        <Image
          ref={pencilRef}
          hidden
          src="/3d/pencil.webp"
          alt=""
          width={440}
          height={440}
          unoptimized
          className={`pointer-events-none absolute left-0 top-0 z-20 h-auto max-w-none ${live ? "opacity-0" : ""}`}
        />
        <canvas ref={canvasRef} aria-hidden className={`pointer-events-none fixed inset-0 z-20 h-full w-full ${live ? "" : "opacity-0"}`} />
      </div>
    </StageContext>
  );
}

/** One 3D object: a picture that the live version replaces in place. Position and size it with classes. */
export function Object3D({ name, className = "", eager = false }: { name: ObjectName; className?: string; eager?: boolean }) {
  const { live } = useStage();
  return (
    <Image
      data-object={name}
      src={`/3d/${name}.webp`}
      alt=""
      width={440}
      height={440}
      unoptimized
      loading={eager ? "eager" : "lazy"}
      draggable={false}
      className={`aspect-square h-auto select-none ${live ? "opacity-0" : ""} ${className}`}
    />
  );
}
