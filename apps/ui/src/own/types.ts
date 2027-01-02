export interface Subject { id: string; name: string; english: boolean; questions: number; size: number; ready: boolean; wanted: boolean; packId: string | null; newer: boolean }
export interface AttemptRow { id: string; kind: 'mock' | 'timed' | 'study'; title: string; questions: number; startedAt: number; limitMs: number | null; usedMs: number; submittedAt: number | null; score: number | null }
export interface Part { name: string; correct: number; total: number }
export interface OwnView {
  status: 'none' | 'premium' | 'free' | 'go-online';
  name: string | null;
  premiumUntil: string | null;
  waiting: boolean;
  link: { code: string } | null;
  subjects: Subject[];
  updating: boolean;
  progress: { subject: string; done: number; total: number } | null;
  problem: string;
  /** Finished papers the website doesn't have yet. */
  unsent: number;
  attempts: AttemptRow[];
  strengths: Part[];
  weakTopics: Part[];
}
export interface SubjectChoices {
  id: string;
  name: string;
  exams: { exam: 'JAMB' | 'WAEC' | 'NECO'; questions: number; topics: { id: string; name: string; questions: number }[]; years: { year: number; questions: number }[] }[];
}
export interface AskedQuestion { id: string; text: string; image: string | null; subject: { id: string; name: string }; options: { id: string; label: string; text: string }[] }
export interface Told { id: string; right: string; explanation: string | null }
export const percent = (p: { correct: number; total: number }) => (p.total ? Math.round((p.correct / p.total) * 100) : 0);
