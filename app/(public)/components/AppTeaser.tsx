const SCHOOL_MESSAGE = "Hello Acadmate, I’d like the PC app for our school’s computer room. Our school is ";

/**
 * Announces the Android and PC apps. When they can be downloaded, swap "coming
 * soon" for the download links.
 */
export function AppTeaser({ wrap, heading, above, whatsappUrl, updatesUrl }: { wrap: string; heading: string; above: string; whatsappUrl: string; updatesUrl: string }) {
  return (
    <section
      id="apps"
      data-ink="#feb12c"
      aria-labelledby="app-heading"
      className="perforated relative overflow-hidden bg-navy-900 py-24 text-white md:py-32"
      style={{ "--above": above } as React.CSSProperties}
    >
      <div className={wrap}>
        <p className="inline-block rounded-xl bg-[#feb12c] px-4 py-1.5 text-lg font-bold text-navy-900">Coming soon</p>
        <h2 id="app-heading" className={`mt-7 ${heading} max-w-5xl`}>
          Acadmate is coming to Android and PC.
        </h2>
        <p className="mt-7 max-w-2xl text-xl leading-snug text-slate-300">
          No data? No wahala. Download your subjects once, then practise and sit full JAMB mocks offline. Schools can run one
          exam for the whole computer room.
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
    </section>
  );
}
