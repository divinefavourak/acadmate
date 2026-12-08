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
