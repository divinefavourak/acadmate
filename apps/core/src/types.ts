export type ExamType = 'JAMB' | 'WAEC' | 'NECO' | 'POST_UTME';

/** What drawing and marking need to know about a question. */
export interface QuestionMeta {
  id: string;
  subjectId: string;
  topicId: string | null;
  proseTextId: string | null;
  examType: string | null;
  year: number | null;
}

export interface Option {
  id: string;
  label: string;
  text: string;
  isCorrect: boolean;
}

/** A question as it comes in a pack. Same shape as acadmate-api/src/modules/packs/pack-file.ts. */
export interface PackQuestion {
  id: string;
  text: string;
  image: string | null;
  year: number | null;
  school: string | null;
  examType: string | null;
  difficulty: string;
  topicId: string | null;
  proseTextId: string | null;
  options: Option[];
  explanation: string | null;
}

export interface PackContents {
  format: number;
  subject: { id: string; code: string; name: string };
  topics: { id: string; name: string }[];
  prose: {
    id: string;
    title: string;
    author: string | null;
    year: number | null;
    summary: string | null;
    themes: string | null;
    sections: { title: string; content: string }[];
  }[];
  questions: PackQuestion[];
  images: Record<string, { type: string; base64: string }>;
}

/** An error whose message can be shown to the person using the app. */
export class EngineError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

/** Object.hasOwn, which older phones don't have. */
export const has = (of: object, key: string): boolean => Object.prototype.hasOwnProperty.call(of, key);
