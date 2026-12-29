"use client";

import { useId } from "react";

/** The CBT computer from the landing page, with a form on its screen. Always light, like the real one. */
export function AuthCard({ bar, wide = false, children }: { bar: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`mx-auto w-full ${wide ? "max-w-xl" : "max-w-md"} rounded-[1.75rem] bg-navy-950 p-2.5 text-slate-900 shadow-[0_10px_0_#04090f,0_50px_70px_-25px_rgba(4,16,32,0.75)] sm:p-3.5`}>
      <div className="overflow-hidden rounded-[1.1rem] bg-white">
        <p className="bg-[#0b3a63] px-5 py-2.5 text-sm font-semibold text-white">{bar}</p>
        <div className="p-5 sm:p-7">{children}</div>
      </div>
    </div>
  );
}

export function AuthHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="font-display text-4xl font-extrabold leading-none tracking-tight sm:text-[2.75rem]">{title}</h1>
      {children && <p className="mt-3 leading-snug text-slate-600">{children}</p>}
    </div>
  );
}

/** A labelled input with an answer bubble that shades itself in once the field is filled properly. */
export function Field({
  label,
  hint,
  aside,
  ...input
}: { label: string; hint?: string; aside?: React.ReactNode } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="field">
      <div className="mb-1.5 flex items-center gap-2">
        <span aria-hidden className="bubble size-4 text-brand-600" />
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        {aside && <span className="ml-auto text-sm">{aside}</span>}
      </div>
      {/* The bubble's CSS needs a placeholder to tell when the field is empty. */}
      <input
        id={id}
        placeholder=" "
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
        className="w-full rounded-xl border-2 border-slate-300 bg-white px-4 py-3 text-base placeholder:text-slate-500 focus:border-brand-600 focus:outline-none focus:ring-4 focus:ring-brand-600/20"
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-slate-600">
          {hint}
        </p>
      )}
    </div>
  );
}

export function FormError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-rose-800">
      {children}
    </p>
  );
}

export function OrDivider() {
  return (
    <div className="my-5 flex items-center gap-3 text-sm text-slate-500">
      <span className="h-0.5 flex-1 bg-slate-200" />
      or
      <span className="h-0.5 flex-1 bg-slate-200" />
    </div>
  );
}

export const AUTH_LINK = "font-bold text-brand-700 underline underline-offset-4";
