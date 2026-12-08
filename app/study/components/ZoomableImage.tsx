"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Components } from "react-markdown";
import { markdownComponents } from "@/app/components/markdownComponents";

/**
 * A diagram in a lesson. On a phone a labelled diagram is too small to read
 * inline, so tapping it opens it full screen, where the browser's own pinch
 * zoom works on it. Escape, the close button or a tap outside closes it.
 */
export default function ZoomableImage({ src, alt }: { src?: string; alt?: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!src) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative block w-full cursor-zoom-in text-left"
        aria-label={alt ? `Enlarge diagram: ${alt}` : "Enlarge diagram"}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- lesson images are arbitrary URLs from the notes */}
        <img src={src} alt={alt ?? ""} className="mx-auto rounded-xl" />
        <span className="not-prose mt-1.5 block text-center text-xs text-slate-500 dark:text-slate-400 group-hover:text-brand-600">
          Tap to enlarge
        </span>
      </button>

      {open && createPortal(
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90" role="dialog" aria-modal="true" aria-label={alt || "Diagram"}>
          <div className="flex justify-end p-3">
            <button
              ref={closeRef}
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20"
            >
              Close
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto p-4" onClick={() => setOpen(false)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={alt ?? ""} className="max-h-full max-w-full rounded-lg bg-white object-contain" />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** The shared Markdown overrides, plus tap-to-enlarge images, for lesson notes. */
export const studyMarkdownComponents: Components = {
  ...markdownComponents,
  // `node` is react-markdown's syntax-tree node; keep it off the DOM.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  img: ({ node, src, alt }) => <ZoomableImage src={typeof src === "string" ? src : undefined} alt={alt} />,
};
