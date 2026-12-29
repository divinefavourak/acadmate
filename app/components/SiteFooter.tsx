import Link from "next/link";
import { OptionBubble } from "@/app/components/SiteHeader";
import { Object3D } from "@/app/components/three/StageProvider";
import "@/app/components/site.css";

const OPTIONS = [
  { href: "/past-questions", label: "Past questions" },
  { href: "/blog", label: "School news" },
  { href: "/forum", label: "Ask the forum" },
  { href: "/login", label: "Sign in" },
];

/**
 * The last question on the paper: where next? On the landing page the
 * pencil finishes by underlining the name (three/trail.ts).
 * `above` is the colour of whatever the footer follows.
 */
export function SiteFooter({ above }: { above?: string }) {
  return (
    <footer
      data-ink="#feb12c"
      className="perforated relative bg-navy-900 text-white [--above:white] dark:[--above:var(--color-navy-950)]"
      style={above ? ({ "--above": above } as React.CSSProperties) : undefined}
    >
      <div className="relative z-[2] mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 pb-12 pt-16 md:flex-row md:items-center md:justify-between md:px-6 md:pt-20">
        <div className="flex items-center gap-2">
          <Object3D name="logo" className="w-20 cursor-pointer md:w-24" />
          <p className="font-display text-4xl font-extrabold tracking-tight md:text-5xl">
            <span data-draw="under">Acadmate</span>
          </p>
        </div>
        <nav aria-label="Footer">
          <p className="font-display text-lg font-bold text-mint-400">Last question. Where next?</p>
          <ul className="mt-3 grid grid-cols-[auto_auto] justify-start gap-x-8 gap-y-1 md:gap-x-12">
            {OPTIONS.map((option, i) => (
              <li key={option.href}>
                <Link
                  href={option.href}
                  className="flex w-fit items-center gap-2.5 py-1.5 font-display text-lg font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white md:text-xl"
                >
                  <OptionBubble letter={"ABCD"[i]} small />
                  {option.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="relative z-[2] mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 pb-7 text-sm text-slate-300 md:px-6">
        <p>&copy; {new Date().getFullYear()} Acadmate Business Consult</p>
        <p className="flex gap-6">
          <Link href="/privacy" className="underline-offset-4 hover:underline">
            Privacy
          </Link>
          <Link href="/terms" className="underline-offset-4 hover:underline">
            Terms
          </Link>
        </p>
      </div>
    </footer>
  );
}
