"use client";

import { useEffect, useRef } from "react";

/**
 * Sets --p on its element: 0 as it enters the window from below, 1 once its top
 * is a quarter of the way down. Children animate from it in CSS. It is 1 in the
 * HTML, so without JavaScript, or with reduced motion, everything is finished.
 */
export function ScrollProgress({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const vh = window.innerHeight;
      const p = (vh * 0.95 - element.getBoundingClientRect().top) / (vh * 0.7);
      element.style.setProperty("--p", Math.min(1, Math.max(0, p)).toFixed(3));
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div ref={ref} style={{ "--p": 1 } as React.CSSProperties} className={className}>
      {children}
    </div>
  );
}
