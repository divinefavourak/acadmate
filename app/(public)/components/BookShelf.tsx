"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";

export interface Book {
  slug: string;
  name: string;
  href: string;
  total: number;
  years: string;
}

// Cover, spine, ink.
const COVERS = [
  ["#0874d4", "#085dab", "#ffffff"],
  ["#feb12c", "#d98d0c", "#0d1d2f"],
  ["#0d1d2f", "#060e18", "#ffffff"],
  ["#ffffff", "#cfdbe6", "#0d1d2f"],
  ["#8cd851", "#69b431", "#0d1d2f"],
] as const;

/**
 * Past papers as a shelf of 3D booklets to flick through, one per subject.
 * Plain CSS 3D: they turn as they cross the middle, and the cover lifts on
 * hover or focus to show what's inside.
 */
export function BookShelf({ books }: { books: Book[] }) {
  const ref = useRef<HTMLUListElement>(null);

  // Each book's --d: how far it is from the middle, -1 to 1.
  useEffect(() => {
    const shelf = ref.current;
    if (!shelf) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const middle = shelf.scrollLeft + shelf.clientWidth / 2;
      for (const book of shelf.children as HTMLCollectionOf<HTMLElement>) {
        const d = (book.offsetLeft + book.offsetWidth / 2 - middle) / (shelf.clientWidth / 2);
        book.style.setProperty("--d", Math.min(1, Math.max(-1, d)).toFixed(3));
      }
    };
    const onChange = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    shelf.addEventListener("scroll", onChange, { passive: true });
    window.addEventListener("resize", onChange);
    return () => {
      cancelAnimationFrame(frame);
      shelf.removeEventListener("scroll", onChange);
      window.removeEventListener("resize", onChange);
    };
  }, []);

  const flick = (direction: 1 | -1) => {
    const shelf = ref.current;
    shelf?.scrollBy({ left: direction * shelf.clientWidth * 0.6, behavior: "smooth" });
  };

  return (
    <div className="relative z-[2]">
      <ul
        ref={ref}
        className="relative flex snap-x gap-7 overflow-x-auto px-[max(1.25rem,calc(50vw-36rem))] -mt-6 pb-24 pt-16 [scrollbar-width:none] sm:gap-10 [&::-webkit-scrollbar]:hidden"
      >
        {books.map((book, i) => {
          const [cover, spine, ink] = COVERS[i % COVERS.length];
          return (
            <li key={book.slug} className="shrink-0 snap-center [perspective:1800px]">
              <Link
                href={book.href}
                className="book group relative block h-72 w-52 sm:h-80 sm:w-60"
                style={{ "--cover": cover, "--spine": spine, color: ink } as React.CSSProperties}
              >
                <span aria-hidden className="book-back" />
                <span aria-hidden className="book-spine" />
                <span aria-hidden className="book-pages">
                  <span className="font-display text-4xl font-extrabold tabular-nums text-navy-900">{book.total.toLocaleString("en-NG")}</span>
                  <span className="text-sm font-semibold text-slate-600">questions</span>
                  <span className="mt-2 text-sm text-slate-600">{book.years}</span>
                </span>
                <span className="book-cover flex flex-col justify-between p-5">
                  <span className="font-display text-[1.6rem] font-extrabold leading-[1.02] tracking-tight sm:text-3xl">
                    {book.name}
                  </span>
                  <span aria-hidden className="flex gap-2">
                    {[0, 1, 2, 3].map((n) => (
                      <span key={n} className={`size-5 rounded-full border-2 border-current ${n === i % 4 ? "bg-current" : ""}`} />
                    ))}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="relative mx-auto -mt-10 flex w-full max-w-6xl justify-end gap-2 px-5 md:px-6">
        {([-1, 1] as const).map((direction) => (
          <button
            key={direction}
            type="button"
            onClick={() => flick(direction)}
            aria-label={direction === 1 ? "More subjects" : "Previous subjects"}
            className="keycap keycap-navy keycap-small size-12 !p-0"
          >
            <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden className={direction === -1 ? "rotate-180" : ""}>
              <path fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" d="M4 10h12m-5-5 5 5-5 5" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}
