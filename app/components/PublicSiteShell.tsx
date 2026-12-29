import { SiteHeader, type NavKey } from "@/app/components/SiteHeader";
import { SiteFooter } from "@/app/components/SiteFooter";
import { display } from "@/app/components/displayFont";
import "@/app/components/site.css";

/**
 * Header and footer for public, crawlable pages (no login): past questions,
 * blog, forum, privacy and terms.
 */
export function PublicSiteShell({
  active,
  bleed = false,
  children,
}: {
  active?: NavKey;
  /**
   * The landing page: it runs edge to edge, starts underneath the floating
   * header, and brings its own SiteFooter so the 3D layer can reach it.
   */
  bleed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`${display.variable} flex flex-col min-h-screen bg-white dark:bg-navy-950 text-slate-900 dark:text-white relative overflow-x-clip`}>
      <SiteHeader active={active} over={bleed} />
      <main className={`relative z-10 flex-1 w-full ${bleed ? "" : "max-w-6xl mx-auto px-4 md:px-6 pt-8 pb-24 md:pt-12 md:pb-40"}`}>
        {children}
      </main>
      {!bleed && <SiteFooter />}
    </div>
  );
}
