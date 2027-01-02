import { useEffect, useState } from "react";
import { apiClient, ApiError } from "@/lib/api/client";

export type AskAbout =
  | { about: "notes"; topicId: string; noteId: string }
  | { about: "mistake"; resultId: string; questionId: string }
  | { about: "plan" };

export interface TutorStatus {
  available: boolean;
  premium: boolean;
  limit: number;
  left: number;
}

/** What to tell the student, and whether Premium would help. */
export interface Trouble {
  text: string;
  upgrade: boolean;
}

/** Null until we know, so nothing shows that might then disappear. */
export function useTutor() {
  const [status, setStatus] = useState<TutorStatus | null>(null);
  useEffect(() => {
    // The AI is an extra: if this fails, the page works without it.
    apiClient<TutorStatus>("/api/tutor").then(setStatus, () => {});
  }, []);
  const setLeft = (left: number) => setStatus((s) => s && { ...s, left });
  return { status: status?.available ? status : null, setLeft };
}

export function troubleOf(err: unknown): Trouble {
  // apiClient throws this word when its own time runs out.
  if (err === "timeout") return { text: "That took too long. Try again.", upgrade: false };
  if (!(err instanceof ApiError)) return { text: "No answer came back. Check your internet, then try again.", upgrade: false };
  if (err.status === 408) return { text: "That took too long. Try again.", upgrade: false };
  if (err.status === 429) return { text: "That’s a lot of questions at once. Wait a minute, then try again.", upgrade: false };
  return { text: err.message, upgrade: err.body.error === "AI_FREE_LIMIT" };
}

export function leftLabel({ premium, left }: TutorStatus): string {
  if (left === 0) return premium ? "None left today" : "No free questions left";
  return premium ? `${left} left today` : `${left} free ${left === 1 ? "question" : "questions"} left`;
}
