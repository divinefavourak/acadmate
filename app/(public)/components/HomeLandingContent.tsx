import Link from "next/link";
import Image from "next/image";
import { categoryLabel, type BlogCategory } from "@/app/blog/categories";
import { HUB_PATH, aboutCount, capitalise, subjectPath, yearRange, type HubData } from "@/lib/pastQuestions";
import { PlayHero, type DemoQuestion } from "./PlayHero";
import { CountdownTag, JambCountdown, type JambDate } from "./JambCountdown";
import { AppTeaser } from "./AppTeaser";
import { BookShelf } from "./BookShelf";
import { ScrollProgress } from "./ScrollProgress";
import { Object3D, StageProvider } from "@/app/components/three/StageProvider";
import { SiteFooter } from "@/app/components/SiteFooter";
import { WhatsAppIcon } from "@/app/components/WhatsAppIcon";
import { WHATSAPP_UPDATES_GROUP_URL } from "@/lib/community";
import "./home.css";

export interface RecentBlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  coverImageUrl: string | null;
  category: BlogCategory;
  publishedAt: string;
  author: { name: string | null } | null;
}

const WHATSAPP_URL = "https://wa.me/2349031843486";
/** Above the pencil line, which runs between the section colours and their content. */
const WRAP = "relative z-[2] mx-auto w-full max-w-6xl px-5 md:px-6";
const H2 = "font-display text-[clamp(2.9rem,7.2vw,6.5rem)] font-extrabold leading-[0.93] tracking-[-0.035em] text-balance";

/**
 * Landing page body: a CBT computer to play with, then one full-width colour
 * per idea, joined by one pencil line that is drawn as you scroll ([data-draw], three/trail.ts).
 * Counts are rounded down (aboutCount) so the copy never overstates and doesn't
 * go stale. Sections with no data are left out.
 */
export default function HomeLandingContent({
  hub,
  questions,
  recentPosts = [],
  jamb = null,
}: {
  hub: HubData | null;
  questions: DemoQuestion[];
  recentPosts?: RecentBlogPost[];
  jamb?: JambDate | null;
}) {
  const subjects = hub?.subjects ?? [];
  const count = hub ? capitalise(aboutCount(hub.total)) : null;
  const books = subjects.map((s) => ({
    slug: s.slug,
    name: s.name,
    href: subjectPath(s.slug),
    total: s.total,
    years: yearRange(s.years),
  }));

  return (
    <StageProvider className="relative">
      {/* ── PLAY ── */}
      <section data-ink="#ffffff" className="relative overflow-hidden bg-brand-600 pt-[5.5rem] text-white">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(60rem_40rem_at_78%_40%,#4fadf9,transparent_70%)] opacity-70" />
        <div className={`${WRAP} grid items-center gap-12 pb-24 pt-10 md:pb-28 lg:min-h-[calc(100svh-5.5rem)] lg:grid-cols-[1fr_1.05fr] lg:gap-10 lg:pb-14 lg:pt-4`}>
          <div className="relative">
            {jamb && <CountdownTag {...jamb} />}
            <h1 className="font-display text-[clamp(3.1rem,14vw,5.6rem)] font-extrabold leading-[0.9] tracking-[-0.04em] text-balance lg:text-[clamp(4rem,6.6vw,6.6rem)]">
              Practise JAMB the way you’ll <span data-draw="under" className="whitespace-nowrap">sit it.</span>
            </h1>
            <p className="mt-10 max-w-md text-xl leading-snug text-white">
              {count ? `${count} past questions with answers. ` : "Past questions with answers. "}
              Answer one now.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Link href="/register" className="keycap">
                Start practising free
              </Link>
              <Link href={HUB_PATH} className="py-2 text-lg font-bold underline decoration-2 underline-offset-[6px]">
                Read past questions
              </Link>
            </div>
          </div>
          {questions.length > 0 ? (
            <PlayHero questions={questions} />
          ) : (
            <div aria-hidden className="grid grid-cols-2 gap-6 px-6">
              <Object3D name="timer" eager className="w-full" />
              <Object3D name="paper" eager className="w-full" />
            </div>
          )}
        </div>
      </section>

      {jamb && <JambCountdown {...jamb} className={WRAP} />}

      <AppTeaser
        wrap={WRAP}
        heading={H2}
        above={jamb ? "#dcefff" : "var(--color-brand-600)"}
        whatsappUrl={WHATSAPP_URL}
        updatesUrl={WHATSAPP_UPDATES_GROUP_URL}
      />

      {/* ── PAPERS ── */}
      {books.length > 0 && (
        <section
          data-ink="#0d1d2f"
          aria-labelledby="papers-heading"
          className="perforated relative overflow-hidden bg-mint-400 pb-20 pt-24 text-navy-900 md:pb-28 md:pt-36"
          style={{ "--above": "var(--color-navy-900)" } as React.CSSProperties}
        >
          <div className={WRAP}>
            <h2 id="papers-heading" className={H2}>
              Pick a paper.
              <br />
              <span data-draw="round" className="inline-block">
                Open it.
              </span>
            </h2>
            <p className="mt-12 max-w-sm text-xl leading-snug">Every question comes with its answer, free to read.</p>
          </div>
          <BookShelf books={books} />
        </section>
      )}

      {/* ── SCORE ── */}
      <section
        data-ink="#feb12c"
        aria-labelledby="score-heading"
        className="perforated relative overflow-hidden bg-navy-900 py-24 text-white md:py-36"
        style={{ "--above": "var(--color-mint-400)" } as React.CSSProperties}
      >
        <div className={`${WRAP} grid items-center gap-14 lg:grid-cols-[1fr_1.1fr]`}>
          <div className="lg:self-end lg:pb-24">
            <h2 id="score-heading" className={`${H2} lg:text-[clamp(4rem,5.6vw,5.4rem)]`}>
              Watch your score climb.
            </h2>
            <p className="mt-6 max-w-md text-xl leading-snug text-slate-300">
              JAMB marks you out of 400. Acadmate marks every subject and topic you practise, so you know what to read
              next.
            </p>
          </div>
          <ScoreBars />
        </div>
      </section>

      {/* ── PRICING ── */}
      <section
        id="pricing"
        data-ink="#0d1d2f"
        aria-labelledby="pricing-heading"
        className="perforated relative overflow-hidden bg-[#feb12c] py-24 text-navy-900 md:py-36"
        style={{ "--above": "var(--color-navy-900)" } as React.CSSProperties}
      >
        <div className={`${WRAP}`}>
          <h2 id="pricing-heading" className={H2}>
            <span data-draw="under-back">Start free.</span>
          </h2>
          <p className="mt-9 max-w-sm text-xl leading-snug">Go Premium for a year with one payment. Nothing renews by itself.</p>
          <div className="mt-12 grid gap-5 md:mt-20 md:grid-cols-2">
            <Plan name="Free" price="₦0" features={FREE} className="bg-white">
              <Link href="/register" className="keycap keycap-blue">
                Create free account
              </Link>
            </Plan>
            <Plan name="Premium" price="One year" features={PREMIUM} className="bg-navy-900 text-white">
              <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="keycap [--focus:white]">
                Ask the price on WhatsApp
              </a>
            </Plan>
          </div>
        </div>
      </section>

      {/* ── NEWS ── */}
      {recentPosts.length > 0 && (
        <section
          data-ink="#1a91f0"
          aria-labelledby="blog-heading"
          className="perforated relative bg-background py-24 md:py-32"
          style={{ "--above": "#feb12c" } as React.CSSProperties}
        >
          <div className={WRAP}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 id="blog-heading" className={H2}>
                <span data-draw="under">School news</span>
              </h2>
              <Link href="/blog" className="pb-2 text-lg font-bold underline decoration-2 underline-offset-[6px]">
                All news
              </Link>
            </div>
            <ul className="mt-12 grid gap-x-6 gap-y-10 md:grid-cols-3">
              {recentPosts.slice(0, 3).map((post) => (
                <li key={post.id}>
                  <Link href={`/blog/${post.slug}`} className="group block">
                    <Cover post={post} className="aspect-[16/10] rounded-2xl" sizes="(min-width: 768px) 360px, 100vw" />
                    <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">
                      {categoryLabel(post.category)}, {formatDate(post.publishedAt)}
                    </p>
                    <h3 className="mt-1 line-clamp-3 font-display text-2xl font-bold leading-tight group-hover:underline">
                      {post.title}
                    </h3>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* ── CLOSE: the pencil shades an answer ── */}
      <section data-ink="#ffffff" className="relative overflow-hidden bg-brand-600 pb-28 pt-28 text-white md:pb-36 md:pt-40">
        <div className={`${WRAP} text-center`}>
          <div aria-hidden className="mx-auto grid max-w-2xl grid-cols-4 gap-4 md:gap-8">
            {["A", "B", "C", "D"].map((label) => (
              <span
                key={label}
                data-draw={label === "C" ? "round-back" : undefined}
                className="relative flex aspect-square items-center justify-center rounded-full border-[6px] border-white font-display text-4xl font-extrabold md:border-8 md:text-6xl"
              >
                {label === "C" && (
                  <span data-fill className="absolute inset-1.5 rounded-full bg-navy-900 [--fill:1] [transform:scale(var(--fill))]" />
                )}
                <span className="relative">{label}</span>
              </span>
            ))}
          </div>
          <h2 className={`mx-auto mt-14 max-w-[13ch] ${H2}`}>One subject. Twenty questions. Go.</h2>
          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link href="/register" className="keycap">
              Start practising free
            </Link>
            <a href={WHATSAPP_UPDATES_GROUP_URL} target="_blank" rel="noopener noreferrer" className="keycap keycap-navy">
              <WhatsAppIcon className="size-5 text-mint-400" />
              Get JAMB updates
            </a>
          </div>
        </div>
      </section>

      <SiteFooter above="var(--color-brand-600)" />
    </StageProvider>
  );
}

// ─── Content ─────────────────────────────────────────────────────────────────

const FREE = [
  "Past questions with answers",
  "Worked explanations",
  "Limited CBT practice and study notes",
  "Scores, analytics and leaderboard",
  "Literature guide",
];

const PREMIUM = [
  "Everything in Free",
  "Unlimited CBT practice by subject and topic",
  "Study notes for every topic",
  "Full UTME mock: four subjects, two hours",
  "Email alerts for new posts",
  "Priority WhatsApp support",
];

// ─── Pieces ──────────────────────────────────────────────────────────────────

function Plan({
  name,
  price,
  features,
  className,
  children,
}: {
  name: string;
  price: string;
  features: string[];
  className: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex flex-col rounded-[2rem] p-7 md:p-10 ${className}`}>
      <h3 className="font-display text-4xl font-extrabold tracking-tight md:text-5xl">{name}</h3>
      <p className="mt-2 text-lg">{price}</p>
      <ul className="mb-9 mt-6 space-y-3">
        {features.map((feature) => (
          <li key={feature} className="flex gap-3">
            <svg viewBox="0 0 20 20" width="20" height="20" className="mt-0.5 shrink-0 text-mint-500" aria-hidden>
              <path fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" d="m4.5 10.5 3.5 3.5 7.5-8" />
            </svg>
            {feature}
          </li>
        ))}
      </ul>
      <div className="mt-auto grid">{children}</div>
    </div>
  );
}

/** A post's cover picture, or the brand mark on a tint when the post has none. */
function Cover({ post, className, sizes }: { post: RecentBlogPost; className: string; sizes: string }) {
  return (
    <span className={`relative block overflow-hidden bg-slate-100 dark:bg-slate-800 ${className}`}>
      {post.coverImageUrl ? (
        // Covers are on Cloudinary at assorted sizes; a plain img keeps them uncropped by the optimiser.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.coverImageUrl}
          alt=""
          loading="lazy"
          sizes={sizes}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center bg-linear-to-br from-brand-100 to-mint-100 dark:from-brand-900/40 dark:to-mint-900/30">
          <Image src="/brand/mark.svg" alt="" width={56} height={56} className="opacity-70" />
        </span>
      )}
    </span>
  );
}

const EXAMPLE = [
  { subject: "English", score: 71, colours: ["#1a91f0", "#085dab", "#89cafd"] },
  { subject: "Physics", score: 64, colours: ["#34d29b", "#0b966c", "#a5f3d2"] },
  { subject: "Chemistry", score: 52, colours: ["#feb12c", "#c67f08", "#ffd98a"] },
  { subject: "Maths", score: 69, colours: ["#8cd851", "#5fa52b", "#cdf3a8"] },
];

/** A made-up practice result as 3D bars that grow as the section scrolls in. */
function ScoreBars() {
  const total = EXAMPLE.reduce((t, r) => t + r.score, 0);
  return (
    <ScrollProgress>
      <figure>
        <p className="flex items-center justify-between gap-4">
          <span className="font-display text-7xl font-extrabold tabular-nums tracking-tight md:text-9xl">
            {total}
            <span className="text-3xl text-slate-400 md:text-5xl">/400</span>
          </span>
          <Object3D name="timer" className="w-24 md:w-40" />
        </p>
        <div aria-hidden data-draw="rise" className="mb-10 mr-10 mt-6 h-24 md:mr-16 md:h-32" />
        <div className="grid h-72 grid-cols-4 items-end gap-9 pr-9 md:h-80 md:gap-14 md:pr-12">
          {EXAMPLE.map(({ subject, score, colours: [front, side, top] }, i) => (
            <div key={subject} className="flex h-full flex-col justify-end [perspective:1200px]">
              <div
                className="bar"
                style={{ "--score": score, "--delay": i * 0.15, "--front": front, "--side": side, "--top": top } as React.CSSProperties}
              >
                <span className="absolute inset-x-0 bottom-3 text-center font-display text-2xl font-extrabold tabular-nums text-navy-950 md:text-4xl">
                  {score}
                </span>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-4 gap-9 pr-9 text-center text-sm font-semibold md:gap-14 md:pr-12 md:text-base">
          {EXAMPLE.map(({ subject }) => (
            <span key={subject}>{subject}</span>
          ))}
        </div>
        <figcaption className="mt-6 text-slate-400">An example result, not a real student’s.</figcaption>
      </figure>
    </ScrollProgress>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}
