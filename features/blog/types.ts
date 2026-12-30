export type ReactionType = "LIKE" | "LOVE" | "FIRE" | "INSIGHTFUL";

export interface ReactionSummary {
  counts: Record<ReactionType, number>;
  mine: ReactionType | null;
}

export interface CommentAuthor {
  id: string;
  name: string | null;
  /** Acadmate staff. */
  isTeam: boolean;
  avatarConfig: Record<string, unknown> | null;
}

export interface BlogReply {
  id: string;
  parentId: string | null;
  deleted: boolean;
  /** null once deleted, like author. */
  body: string | null;
  author: CommentAuthor | null;
  editedAt: string | null;
  createdAt: string;
  reactions: ReactionSummary;
}

export interface BlogThread extends BlogReply {
  replies: BlogReply[];
}

export interface CommentListResponse {
  comments: BlogThread[];
  /** The linked comment's thread, when it isn't in `comments`. */
  focused: BlogThread | null;
  /** Comments and replies, without deleted ones. */
  total: number;
  /** Pass to the next call; null on the last page. */
  nextCursor: string | null;
}

export type ReportReason = "SPAM" | "ABUSE" | "OFF_TOPIC" | "OTHER";

export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "SPAM", label: "Spam or advertising" },
  { value: "ABUSE", label: "Abusive or hateful" },
  { value: "OFF_TOPIC", label: "Off topic" },
  { value: "OTHER", label: "Something else" },
];

export interface AdminComment {
  id: string;
  parentId: string | null;
  body: string;
  editedAt: string | null;
  createdAt: string;
  author: { id: string; name: string | null };
  post: { slug: string; title: string; publishedAt: string | null };
  /** Open reports only. */
  reports: { id: string; reason: ReportReason; note: string | null; reporter: { name: string | null } }[];
}

/** The signed-in reader, or null for a guest. */
export interface Viewer {
  id: string;
  name: string | null;
  role: string;
  studentProfile: { avatarConfig: Record<string, unknown> | null } | null;
}
