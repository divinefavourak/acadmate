export type ReactionType = "LIKE" | "LOVE" | "FIRE" | "INSIGHTFUL";

export interface ReactionSummary {
  counts: Record<ReactionType, number>;
  mine: ReactionType | null;
}

export interface BlogReply {
  id: string;
  parentId: string | null;
  deleted: boolean;
  /** null once deleted, like author. */
  body: string | null;
  author: { id: string; name: string | null } | null;
  editedAt: string | null;
  createdAt: string;
  reactions: ReactionSummary;
}

export interface BlogThread extends BlogReply {
  replies: BlogReply[];
}

export interface CommentListResponse {
  comments: BlogThread[];
  /** Comments and replies, without deleted ones. */
  total: number;
  /** Top-level comments, with deleted placeholders: what paging counts. */
  topLevelTotal: number;
  limit: number;
  offset: number;
}

export interface AdminComment {
  id: string;
  parentId: string | null;
  body: string;
  editedAt: string | null;
  createdAt: string;
  author: { id: string; name: string | null };
  post: { slug: string; title: string; publishedAt: string | null };
}

/** The signed-in reader, or null for a guest. */
export interface Viewer {
  id: string;
  role: string;
}
