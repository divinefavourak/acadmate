import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

/**
 * The 404 page, drawn as one row of a JAMB answer sheet: question 404, four
 * bubbles, none shaded. The page simply isn't on this paper.
 */
export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-16 bg-slate-50 dark:bg-navy-950">
      <div className="w-full max-w-md text-center">
        <div
          className="mx-auto mb-10 inline-flex items-center gap-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-4 font-mono"
          aria-hidden
        >
          <span className="text-2xl font-bold tabular-nums text-slate-800 dark:text-slate-100">404.</span>
          {["A", "B", "C", "D"].map((label) => (
            <span
              key={label}
              className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-400"
            >
              {label}
            </span>
          ))}
        </div>

        <h1 className="text-3xl font-bold tracking-tight">This page isn&apos;t on the paper</h1>
        <p className="mt-3 text-slate-600 dark:text-slate-400 leading-relaxed">
          No option fits: the link may be old, or the address has a typo. Everything else is where you left it.
        </p>

        <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
          <Link href="/" className="btn-primary px-6 py-3">
            Go to the home page
          </Link>
          <Link href="/past-questions" className="btn-secondary px-6 py-3">
            JAMB past questions
          </Link>
        </div>
      </div>
    </main>
  );
}
