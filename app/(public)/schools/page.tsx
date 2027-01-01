import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";

// Not linked from the menus and kept out of search until the Windows app is
// ready to download. Then: drop `noindex`, add it to the sitemap and footer.
export const metadata: Metadata = buildMetadata({
  title: "Acadmate for Schools",
  description: "CBT practice and exams for secondary school computer rooms. Works without internet once it is set up.",
  path: "/schools",
  noindex: true,
});

export const revalidate = 3600;

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const DEFAULT_WHATSAPP = "2349031843486";
const MESSAGE = "Hello Acadmate, I’d like to know more about the app for schools. Our school is ";

interface SchoolInfo {
  bands: { upTo: number; priceNaira: number }[];
  whatsappNumber: string;
}

async function getSchoolInfo(): Promise<SchoolInfo> {
  const fallback = { bands: [], whatsappNumber: DEFAULT_WHATSAPP };
  if (!API_URL) return fallback;
  try {
    const res = await fetch(`${API_URL}/api/public/school-prices`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return fallback;
    const info = (await res.json()) as SchoolInfo;
    return { bands: info.bands, whatsappNumber: info.whatsappNumber || DEFAULT_WHATSAPP };
  } catch {
    return fallback;
  }
}

const FEATURES = [
  ["No internet during exams", "One main PC holds the questions. The other computers connect to it over your school network."],
  ["Everyone starts together", "Students sign in and wait. One admin presses Start, and every computer begins at the same moment."],
  ["JAMB practice and mocks", "Past questions by subject, and full mocks with the real timing."],
  ["Your teachers’ own exams", "Type questions in or bring them from Excel, and the app marks them."],
  ["Results straight away", "See scores by class, student and topic. Print them or export to Excel."],
  ["Nothing lost if the light goes", "Every answer is saved as it is picked, so the exam continues from where it stopped."],
];

export default async function SchoolsPage() {
  const { bands, whatsappNumber } = await getSchoolInfo();
  const whatsapp = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(MESSAGE)}`;

  return (
    <div className="mx-auto max-w-4xl text-slate-800 dark:text-slate-200">
      <p className="text-sm font-semibold text-brand-600 dark:text-brand-400">Coming soon for Windows</p>
      <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight md:text-5xl">CBT for your school’s computer room</h1>
      <p className="mt-4 max-w-2xl text-lg text-slate-600 dark:text-slate-300">
        Practice, mocks and your own exams on the computers you already have. Once it is set up, it works without internet.
      </p>
      <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn-primary mt-7 inline-flex px-6 py-3">
        Ask about it on WhatsApp
      </a>

      <h2 className="mt-16 font-display text-2xl font-bold">What it will do</h2>
      <dl className="mt-6 grid gap-x-10 gap-y-7 sm:grid-cols-2">
        {FEATURES.map(([title, text]) => (
          <div key={title}>
            <dt className="font-semibold">{title}</dt>
            <dd className="mt-1 text-slate-600 dark:text-slate-300">{text}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-16 font-display text-2xl font-bold">Price</h2>
      {bands.length === 0 ? (
        <p className="mt-3 text-slate-600 dark:text-slate-300">
          You pay once a year, based on how many computers you use. Message us with your number of computers for a price.
        </p>
      ) : (
        <>
          <p className="mt-3 text-slate-600 dark:text-slate-300">For one year, paid by bank transfer.</p>
          <table className="mt-5 w-full max-w-lg text-left">
            <thead className="text-sm text-slate-500 dark:text-slate-400">
              <tr>
                <th scope="col" className="py-2 font-medium">Computers</th>
                <th scope="col" className="py-2 text-right font-medium">Price a year</th>
              </tr>
            </thead>
            <tbody>
              {bands.map((b, i) => (
                <tr key={b.upTo} className="border-t border-slate-200 dark:border-slate-700">
                  <td className="py-3">{i === 0 ? `Up to ${b.upTo}` : `${bands[i - 1].upTo + 1} to ${b.upTo}`}</td>
                  <td className="py-3 text-right font-semibold">₦{b.priceNaira.toLocaleString("en-NG")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">More than {bands[bands.length - 1].upTo} computers? Message us for a price.</p>
        </>
      )}

      <h2 className="mt-16 font-display text-2xl font-bold">What you need</h2>
      <p className="mt-3 max-w-2xl text-slate-600 dark:text-slate-300">
        One main PC with 64-bit Windows 10 or later, and a network that joins your computers. Older student computers can use a web browser.
        You need internet to set up, to get new questions and to renew.
      </p>
    </div>
  );
}
