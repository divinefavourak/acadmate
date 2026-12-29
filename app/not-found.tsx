import type { Metadata } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import Link from "next/link";
import { BrandMark } from "./components/BrandMark";
import { NotFoundScene } from "./components/not-found/NotFoundScene";

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
  display: "swap",
  // This file is part of every route's tree, so don't preload its font everywhere.
  preload: false,
});

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

/**
 * The 404 page, on the landing page's navy ground. The zero is an answer-sheet
 * bubble with a pencil through it: the page simply isn't on this paper.
 */
export default function NotFound() {
  return (
    <main
      className={`${display.variable} relative isolate flex min-h-svh flex-col overflow-hidden bg-navy-900 text-white`}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute left-1/2 top-[-12rem] h-[40rem] w-[40rem] -translate-x-1/2 rounded-full bg-[conic-gradient(from_200deg,#1a91f0,#16b985,#8cd851,#1a91f0)] opacity-25 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.09)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      </div>

      <header className="mx-auto w-full max-w-6xl px-4 pt-5 md:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-lg font-display text-xl font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
        >
          <span aria-hidden>
            <BrandMark size={36} tone="dark" />
          </span>
          Acadmate
        </Link>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center px-4 pb-12 text-center">
        <NotFoundScene className="h-[clamp(13rem,46svh,30rem)] w-full max-w-4xl" />

        <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.05] tracking-tight text-balance md:text-6xl">
          This page isn&apos;t on the paper
        </h1>
        <p className="mt-4 max-w-md text-lg leading-relaxed text-slate-200">
          The link may be old, or the address may have a typo.
        </p>

        <div className="mt-8 flex w-full max-w-sm flex-col gap-3 sm:w-auto sm:max-w-none sm:flex-row">
          <Link
            href="/"
            className="rounded-lg bg-white px-6 py-3.5 font-bold text-navy-900 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Go to the home page
          </Link>
          <Link
            href="/past-questions"
            className="rounded-lg border-2 border-white/25 px-6 py-3 font-semibold hover:border-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            JAMB past questions
          </Link>
        </div>
      </div>
    </main>
  );
}
