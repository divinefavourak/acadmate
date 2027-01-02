const SCHOOL_MESSAGE = "Hello Acadmate, I’d like the Windows app for our school’s computer room. Our school is ";

/**
 * Announces the Windows app. When it can be downloaded, swap "coming soon" for
 * the download link. The video has no sound and waits for a tap, to save data.
 */
export function AppTeaser({ wrap, heading, above, whatsappUrl, updatesUrl }: { wrap: string; heading: string; above: string; whatsappUrl: string; updatesUrl: string }) {
  return (
    <section
      id="windows-app"
      data-ink="#feb12c"
      aria-labelledby="app-heading"
      className="perforated relative overflow-hidden bg-navy-900 py-24 text-white md:py-32"
      style={{ "--above": above } as React.CSSProperties}
    >
      <div className={`${wrap} grid items-center gap-12 lg:grid-cols-[1fr_1.25fr] lg:gap-14`}>
        <div>
          <p className="inline-block rounded-xl bg-[#feb12c] px-4 py-1.5 text-lg font-bold text-navy-900">Windows app, coming soon</p>
          <h2 id="app-heading" className={`mt-7 ${heading} lg:text-[clamp(3.5rem,5.2vw,5rem)]`}>
            No internet? No problem.
          </h2>
          <p className="mt-7 max-w-md text-xl leading-snug text-slate-300">
            Students download their subjects once, then practise at home offline. Schools run one exam for the whole computer
            room, and everyone starts together.
          </p>
          <div className="mt-9 flex flex-col items-start gap-x-6 gap-y-4 sm:flex-row sm:flex-wrap sm:items-center">
            <a href={updatesUrl} target="_blank" rel="noopener noreferrer" className="keycap [--focus:white]">
              Tell me when it’s out
            </a>
            <a
              href={`${whatsappUrl}?text=${encodeURIComponent(SCHOOL_MESSAGE)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2 text-lg font-bold underline decoration-2 underline-offset-[6px]"
            >
              Ask about it for a school
            </a>
          </div>
        </div>
        <video
          controls
          muted
          playsInline
          preload="none"
          width={1280}
          height={720}
          poster="/video/windows-app.webp"
          aria-label="A 21-second silent look at the Windows app. An admin starts an exam and three computers begin together. A student practises maths offline, then sees a score for each subject."
          className="aspect-video h-auto w-full rounded-2xl bg-navy-950"
        >
          <source src="/video/windows-app.mp4" type="video/mp4" />
        </video>
      </div>
    </section>
  );
}
