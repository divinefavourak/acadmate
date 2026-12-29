"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Object3D, useStage } from "@/app/components/three/StageProvider";
import type { ObjectName } from "@/app/components/three/objects";

export interface DemoQuestion {
  slug: string;
  subjectName: string;
  year: number;
  text: string;
  options: { label: string; text: string }[];
  answer: string;
}

const KEYS = ["A", "B", "C", "D"] as const;

/**
 * The hero's CBT computer: real past questions on the screen and four big 3D
 * keys in front. Answer by pressing a key, tapping an option, or typing A to D.
 */
export function PlayHero({ questions }: { questions: DemoQuestion[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const { press } = useStage();
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Record<number, string>>({});

  const q = questions[index];
  const picked = picks[index];
  const right = picked === q.answer;
  const last = index === questions.length - 1;
  const score = questions.filter((item, i) => picks[i] === item.answer).length;

  const pick = useCallback(
    (label: string) => {
      if (picked || !q.options.some((o) => o.label === label)) return;
      setPicks((p) => ({ ...p, [index]: label }));
      press(label, label === q.answer);
    },
    [picked, q, index, press],
  );

  // The real keyboard works too, while the computer is on screen and nothing else has the keys.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if ((e.target as HTMLElement).closest("input, select, textarea, [contenteditable]")) return;
      const box = rootRef.current?.getBoundingClientRect();
      if (!box || box.bottom < 0 || box.top > window.innerHeight) return;
      const typed = e.key.toUpperCase();
      if (typed === "N") setIndex((i) => Math.min(questions.length - 1, i + 1));
      else if (typed === "P") setIndex((i) => Math.max(0, i - 1));
      else pick(typed);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pick, questions.length]);

  return (
    <div ref={rootRef} className="relative mx-auto w-full max-w-[38rem] pt-[4.5rem] md:pt-24">
      {/* The logo, jumping for joy on top of the computer. */}
      <Object3D name="logo" eager className="absolute right-3 top-[-0.4rem] z-10 w-24 cursor-pointer md:right-8 md:top-0 md:w-28" />
      <section
        aria-label="Try a real JAMB question"
        className="relative rounded-[1.75rem] bg-navy-950 p-2.5 text-slate-900 shadow-[0_10px_0_#04090f,0_50px_70px_-25px_rgba(4,16,32,0.75)] sm:p-3.5 lg:[transform:perspective(1600px)_rotateY(-9deg)_rotateX(4deg)]"
      >
        <div className="overflow-hidden rounded-[1.1rem] bg-white">
          <div className="flex items-center justify-between gap-3 bg-[#0b3a63] px-4 py-2.5 text-sm font-semibold text-white">
            <span className="truncate">
              {q.subjectName}, JAMB {q.year}
            </span>
            <span className="shrink-0 tabular-nums">
              {index + 1} of {questions.length}
            </span>
          </div>
          <div className="flex min-h-[20rem] flex-col p-4 sm:min-h-[18.5rem] sm:p-5">
            <p className="text-lg font-semibold leading-snug sm:text-xl">{q.text}</p>
            <ul className="mt-4 grid gap-1.5">
              {q.options.map((o) => {
                const state = !picked
                  ? "border-slate-200 hover:border-brand-600 hover:bg-brand-50"
                  : o.label === q.answer
                    ? "border-mint-600 bg-mint-100"
                    : o.label === picked
                      ? "border-rose-400 bg-rose-50"
                      : "border-slate-100 text-slate-500";
                return (
                  <li key={o.label}>
                    <button
                      type="button"
                      onClick={() => pick(o.label)}
                      aria-disabled={!!picked}
                      aria-pressed={picked === o.label}
                      className={`flex w-full items-baseline gap-3 rounded-lg border-2 px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 aria-disabled:cursor-default ${state}`}
                    >
                      <span className="font-bold">{o.label}</span>
                      {o.text}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="mt-auto flex min-h-14 items-end justify-between gap-3 pt-3">
              <p aria-live="polite" className="text-sm leading-snug sm:text-base">
                {picked ? (
                  <>
                    <strong className={right ? "text-mint-700" : "text-rose-700"}>
                      {right ? "Correct!" : `Not this one. It’s ${q.answer}.`}
                    </strong>{" "}
                    <Link href={`/question/${q.slug}`} className="font-semibold text-brand-700 underline underline-offset-4">
                      See why
                    </Link>
                  </>
                ) : (
                  <span className="text-slate-500">Press a key below to answer</span>
                )}
              </p>
              {picked &&
                (last ? (
                  <Link href="/register" className="keycap keycap-blue keycap-small shrink-0">
                    {score} of {questions.length}. Keep going
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIndex(index + 1)}
                    className="keycap keycap-blue keycap-small shrink-0"
                  >
                    Next question
                  </button>
                ))}
            </div>
          </div>
        </div>
      </section>

      {/* The same four answers as the buttons on screen, so hidden from screen readers. */}
      <div aria-hidden className="mx-auto mt-6 grid max-w-[29rem] grid-cols-4 gap-2 sm:gap-3">
        {KEYS.map((label) => (
          <button key={label} type="button" tabIndex={-1} onClick={() => pick(label)} className="cursor-pointer">
            <Object3D name={`key-${label.toLowerCase()}` as ObjectName} eager className="w-full" />
          </button>
        ))}
      </div>
    </div>
  );
}
