import { apiClient, type FetchOptions } from "@/lib/api/client";
import { ensureToken, getToken } from "@/lib/api/auth";
import { ensureVisitorId, readVisitorId } from "./visitorId";
import type {
  AdminComment,
  BlogReply,
  CommentListResponse,
  ReactionSummary,
  ReactionType,
  ReportReason,
  Viewer,
} from "./types";

let restoring: Promise<unknown> | null = null;

/**
 * The blog is public, so nothing above it restores the sign-in after a page
 * load. Every call here does that first; calls made together share one request.
 * An expired session throws instead of sending a reader to the login page.
 */
async function blogClient<T>(path: string, options: FetchOptions = {}): Promise<T> {
  if (!getToken()) {
    restoring ??= ensureToken().finally(() => {
      restoring = null;
    });
    await restoring;
  }
  return apiClient<T>(path, { ...options, on401: "throw" });
}

function withVisitor(params: Record<string, string> = {}): string {
  const visitorId = readVisitorId();
  const qs = new URLSearchParams({ ...params, ...(visitorId ? { visitorId } : {}) }).toString();
  return qs ? `?${qs}` : "";
}

/** Who is reading. Any failure counts as a guest; the API still checks every write. */
export async function getViewer(): Promise<Viewer | null> {
  if (!getToken() && !(await ensureToken())) return null;
  try {
    return await blogClient<Viewer>("/api/users/me");
  } catch {
    return null;
  }
}

const post = (slug: string) => `/api/blog/${encodeURIComponent(slug)}`;
const comment = (id: string) => `/api/blog/comments/${encodeURIComponent(id)}`;

export function getPostReactions(slug: string): Promise<ReactionSummary> {
  return blogClient(`${post(slug)}/reactions${withVisitor()}`);
}

function putReaction(path: string, type: ReactionType | null): Promise<ReactionSummary> {
  return blogClient(path, { method: "PUT", body: JSON.stringify({ type, visitorId: ensureVisitorId() }) });
}

export function setPostReaction(slug: string, type: ReactionType | null) {
  return putReaction(`${post(slug)}/reaction`, type);
}

export function setCommentReaction(id: string, type: ReactionType | null) {
  return putReaction(`${comment(id)}/reaction`, type);
}

export function listComments(
  slug: string,
  page: { limit: number; cursor?: string; focus?: string | null },
): Promise<CommentListResponse> {
  return blogClient(
    `${post(slug)}/comments${withVisitor({
      limit: String(page.limit),
      ...(page.cursor ? { cursor: page.cursor } : {}),
      ...(page.focus ? { focus: page.focus } : {}),
    })}`,
  );
}

export function createComment(slug: string, body: string, parentId?: string): Promise<{ comment: BlogReply }> {
  return blogClient(`${post(slug)}/comments`, { method: "POST", body: JSON.stringify({ body, parentId }) });
}

export function editComment(id: string, body: string): Promise<{ comment: BlogReply }> {
  return blogClient(comment(id), { method: "PATCH", body: JSON.stringify({ body }) });
}

/** `placeholder` is true when the comment had replies and now shows as deleted. */
export function deleteComment(id: string): Promise<{ deleted: true; placeholder: boolean }> {
  return blogClient(comment(id), { method: "DELETE" });
}

export function reportComment(id: string, reason: ReportReason, note?: string): Promise<{ reported: true }> {
  return blogClient(`${comment(id)}/report`, { method: "POST", body: JSON.stringify({ reason, note }) });
}

export function dismissReports(id: string) {
  return apiClient(`/api/admin/blog/comments/${encodeURIComponent(id)}/dismiss-reports`, { method: "POST" });
}

export function listAllComments(page: { limit: number; offset: number; filter: "all" | "reported" }) {
  return apiClient<{ comments: AdminComment[]; total: number }>(
    `/api/admin/blog/comments?limit=${page.limit}&offset=${page.offset}&filter=${page.filter}`,
  );
}
