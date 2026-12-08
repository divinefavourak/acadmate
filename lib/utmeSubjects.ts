// A JAMB UTME combination: Use of English for every candidate, plus three
// subjects the student picks (Mathematics included: arts students don't sit it).
// Post-UTME papers add English, Mathematics and General Knowledge themselves on
// top of this combination (ExamFactoryService.buildPostUtme skips overlaps).

/** Subjects every UTME candidate sits, shown as fixed in the picker. */
export const UTME_COMPULSORY_LABELS = ["Use of English"];

/**
 * Codes that never go in the picker: English is automatic, and General
 * Knowledge is a Post-UTME paper, not a UTME subject.
 */
export const NOT_PICKABLE_CODES = ["ENG", "GEN"];

/** How many subjects the student picks besides English. */
export const UTME_PICKS = 3;

/**
 * Common UTME combinations by department, offered in onboarding as one-tap
 * starting points. They are typical, not official: every course sets its own
 * requirements in the JAMB brochure, and the picker says so.
 */
export const DEPARTMENTS: {
  name: string;
  combos: { label: string; codes: [string, string, string] }[];
}[] = [
  {
    name: "Sciences",
    combos: [
      { label: "Medicine and health", codes: ["BIO", "CHM", "PHY"] },
      { label: "Engineering and computing", codes: ["MTH", "PHY", "CHM"] },
      { label: "Agriculture", codes: ["BIO", "CHM", "AGR"] },
    ],
  },
  {
    name: "Social Sciences",
    combos: [
      { label: "Economics", codes: ["MTH", "ECO", "GOV"] },
      { label: "Accounting and business", codes: ["MTH", "ECO", "ACC"] },
      { label: "Political science", codes: ["GOV", "ECO", "LIT"] },
    ],
  },
  {
    name: "Arts & Humanities",
    combos: [
      { label: "Law, English and languages", codes: ["LIT", "GOV", "CRK"] },
      { label: "Mass communication", codes: ["LIT", "GOV", "ECO"] },
    ],
  },
];
