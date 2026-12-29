import Link from "next/link";
import { BrandMark } from "@/app/components/BrandMark";
import { ThemeToggle } from "@/app/components/ThemeToggle";

export const NAV = [
  { href: "/", label: "Home", key: "home" },
  { href: "/past-questions", label: "Past questions", key: "past-questions" },
  { href: "/blog", label: "Blog", key: "blog" },
  { href: "/forum", label: "Forum", key: "forum" },
] as const;

export type NavKey = (typeof NAV)[number]["key"];

/** The logo with the name beside it. */
export function BrandLink({ className = "", tone }: { className?: string; tone?: "dark" }) {
  return (
    <Link href="/" className={`flex shrink-0 items-center gap-2 font-display font-extrabold tracking-tight ${className}`}>
      <span aria-hidden>
        <BrandMark size={36} tone={tone} priority />
      </span>
      Acadmate
    </Link>
  );
}

/**
 * A floating bar whose links are answer bubbles: the page you are on is shaded
 * in. Server component; the phone menu is a <details> element, so it works
 * without JavaScript. With `over`, the page starts underneath it.
 */
export function SiteHeader({ active, over = false }: { active?: NavKey; over?: boolean }) {
  return (
    <header className={`pointer-events-none sticky top-0 z-50 h-[5.5rem] px-3 pt-3 md:px-6 ${over ? "-mb-[5.5rem]" : ""}`}>
      <div className="pointer-events-auto relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 rounded-[1.4rem] bg-white pl-3 pr-3 text-navy-900 shadow-[0_5px_0_#c3d9ec,0_18px_30px_-12px_rgba(4,16,32,0.45)] dark:bg-[#17304b] dark:text-white dark:shadow-[0_5px_0_#050c15,0_18px_30px_-12px_rgba(0,0,0,0.7)] md:pl-4">
        <BrandLink className="text-xl md:text-2xl" />

        <nav className="hidden items-center gap-7 font-display text-[1.05rem] font-bold lg:flex" aria-label="Main navigation">
          {NAV.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              aria-current={active === item.key ? "page" : undefined}
              className="flex items-center gap-2 py-2"
            >
              <span aria-hidden className={`bubble size-4 text-brand-600 dark:text-mint-400 ${active === item.key ? "bubble-on" : ""}`} />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2.5">
          <ThemeToggle className="hidden rounded-xl p-2 hover:bg-slate-100 dark:hover:bg-white/10 lg:block" />
          <Link href="/login" className="hidden whitespace-nowrap px-1.5 py-2 font-display text-[1.05rem] font-bold underline-offset-4 hover:underline md:block">
            Sign in
          </Link>
          <Link href="/register" className="keycap keycap-gold keycap-small whitespace-nowrap">
            Get started
          </Link>

          <details className="group lg:hidden">
            <summary
              className="flex size-11 cursor-pointer list-none items-center justify-center rounded-xl bg-navy-900 text-white dark:bg-white dark:text-navy-900 [&::-webkit-details-marker]:hidden"
              aria-label="Menu"
            >
              <svg className="group-open:hidden" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden><path d="M4 8h16M4 16h10" /></svg>
              <svg className="hidden group-open:block" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden><path d="M18 6 6 18M6 6l12 12" /></svg>
            </summary>
            <nav
              aria-label="Main navigation"
              className="absolute inset-x-0 top-full mt-4 flex max-h-[calc(100dvh-7rem)] flex-col overflow-y-auto overscroll-contain [scrollbar-color:#ffffff66_transparent] [scrollbar-width:thin] rounded-[1.8rem] bg-navy-900 p-5 text-white shadow-[0_6px_0_#050c15,0_40px_60px_-20px_rgba(4,16,32,0.8)] dark:bg-brand-600 dark:shadow-[0_6px_0_#074a8a,0_40px_60px_-20px_rgba(0,0,0,0.8)]"
            >
              {NAV.map((item, i) => (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active === item.key ? "page" : undefined}
                  className="flex items-center gap-4 rounded-2xl px-2 py-2.5 font-display text-3xl font-extrabold tracking-tight"
                >
                  <OptionBubble letter={"ABCD"[i]} on={active === item.key} />
                  {item.label}
                </Link>
              ))}
              <ThemeToggle label className="flex items-center gap-4 px-4 py-3 text-lg font-semibold" />
              <Link href="/login" className="keycap mt-2 [--focus:white]">
                Sign in
              </Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

/** A lettered answer bubble for a big link. Shading covers the letter, as on a real answer sheet. */
export function OptionBubble({ letter, on = false, small = false }: { letter: string; on?: boolean; small?: boolean }) {
  return (
    <span aria-hidden className={`bubble font-extrabold ${small ? "size-7 text-sm" : "size-10 border-[3px] text-xl"} ${on ? "bubble-on" : ""}`}>
      {letter}
    </span>
  );
}
