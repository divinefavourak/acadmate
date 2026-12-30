"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createComment, deleteComment, editComment, getViewer, listComments } from "@/features/blog/api";
import type { BlogReply, BlogThread, Viewer } from "@/features/blog/types";
import { CommentForm } from "./CommentForm";
import { CommentItem } from "./CommentItem";

const PAGE_SIZE = 20;

/** The comment a link points at, from a hash like #comment-abc. */
function linkedCommentId(): string | null {
  return window.location.hash.match(/^#comment-([\w-]+)$/)?.[1] ?? null;
}

/** Applies `change` to one comment or reply, wherever it sits. */
function updateComment(
  threads: BlogThread[],
  id: string,
  change: <T extends BlogReply>(comment: T) => T,
): BlogThread[] {
  return threads.map((t) =>
    t.id === id ? change(t) : { ...t, replies: t.replies.map((r) => (r.id === id ? change(r) : r)) },
  );
}

/** Removes a comment, and its deleted parent if that was the last reply (as the API does). */
function removeComment(threads: BlogThread[], id: string): BlogThread[] {
  return threads
    .filter((t) => t.id !== id)
    .map((t) => ({ thread: { ...t, replies: t.replies.filter((r) => r.id !== id) }, had: t.replies.length }))
    .filter(({ thread, had }) => !(thread.deleted && had > 0 && thread.replies.length === 0))
    .map(({ thread }) => thread);
}

export function CommentSection({ slug }: { slug: string }) {
  const [threads, setThreads] = useState<BlogThread[] | null>(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // undefined until we know, so signed-in readers never see the sign-in prompt flash.
  // The linked comment, and its thread if it was pinned on top from a later page.
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const scrolledTo = useRef<string | null>(null);
  const [viewer, setViewer] = useState<Viewer | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    getViewer().then((v) => {
      if (!cancelled) setViewer(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const focus = linkedCommentId();
    listComments(slug, { limit: PAGE_SIZE, offset: 0, focus })
      .then((page) => {
        if (cancelled) return;
        setThreads(page.focused ? [page.focused, ...page.comments] : page.comments);
        setPinnedId(page.focused?.id ?? null);
        setLinkedId(focus);
        setTotal(page.total);
        setHasMore(page.comments.length < page.topLevelTotal);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, attempt]);

  // A link to another comment on this page only changes the hash.
  useEffect(() => {
    const onHashChange = () => {
      if (linkedCommentId()) setAttempt((n) => n + 1);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // The browser looked for the comment before it had loaded, so scroll to it now.
  useEffect(() => {
    if (!linkedId || !threads || scrolledTo.current === linkedId) return;
    const target = document.getElementById(`comment-${linkedId}`);
    if (!target) return;
    scrolledTo.current = linkedId;
    target.scrollIntoView({ block: "start" });
  }, [linkedId, threads]);

  async function loadMore() {
    if (!threads || loadingMore) return;
    setLoadingMore(true);
    setFailed(false);
    try {
      // The pinned thread belongs to a later page, so it doesn't count towards this one.
      const offset = threads.filter((t) => t.id !== pinnedId).length;
      const page = await listComments(slug, { limit: PAGE_SIZE, offset });
      // Someone else's new comment shifts the pages, so skip any we already have.
      setThreads((prev) => {
        const seen = new Set((prev ?? []).map((t) => t.id));
        return [...(prev ?? []), ...page.comments.filter((t) => !seen.has(t.id))];
      });
      setTotal(page.total);
      setHasMore(page.offset + page.comments.length < page.topLevelTotal);
    } catch {
      setFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleCreate(body: string, parentId?: string) {
    const { comment } = await createComment(slug, body, parentId);
    setThreads((prev) =>
      parentId
        ? (prev ?? []).map((t) => (t.id === parentId ? { ...t, replies: [...t.replies, comment] } : t))
        : [{ ...comment, replies: [] }, ...(prev ?? [])],
    );
    setTotal((n) => n + 1);
  }

  async function handleEdit(id: string, body: string) {
    const { comment } = await editComment(id, body);
    setThreads((prev) =>
      updateComment(prev ?? [], id, (c) => ({ ...c, body: comment.body, editedAt: comment.editedAt })),
    );
  }

  async function handleDelete(id: string) {
    const { placeholder } = await deleteComment(id);
    setThreads((prev) =>
      placeholder
        ? updateComment(prev ?? [], id, (c) => ({ ...c, deleted: true, body: null, author: null }))
        : removeComment(prev ?? [], id),
    );
    setTotal((n) => Math.max(0, n - 1));
  }

  const loginHref = `/login?callbackUrl=${encodeURIComponent(`/blog/${slug}#comments`)}`;

  return (
    <section id="comments" aria-labelledby="comments-heading" className="mt-12 scroll-mt-28 space-y-6">
      <h2 id="comments-heading" className="text-xl font-bold tracking-tight">
        Comments{threads && total > 0 ? ` (${total})` : ""}
      </h2>

      {viewer === null && (
        <p className="rounded-2xl border border-slate-200 dark:border-white/10 p-5 text-sm text-slate-600 dark:text-slate-400">
          <Link href={loginHref} className="font-semibold text-brand-600 dark:text-brand-400 hover:underline">
            Sign in
          </Link>{" "}
          to comment. It’s free.
        </p>
      )}
      {viewer && threads && (
        <CommentForm label="Write a comment" submitLabel="Post comment" onSubmit={(body) => handleCreate(body)} />
      )}

      {!threads && !failed && (
        <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
          Loading comments…
        </p>
      )}

      {threads?.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">No comments yet. Be the first.</p>
      )}

      {threads && threads.length > 0 && (
        <ul className="space-y-6">
          {threads.map((thread) => (
            <li key={thread.id} className="space-y-4">
              <CommentItem
                comment={thread}
                highlighted={thread.id === linkedId}
                viewer={viewer ?? null}
                onReply={(body) => handleCreate(body, thread.id)}
                onEdit={(body) => handleEdit(thread.id, body)}
                onDelete={() => handleDelete(thread.id)}
              />
              {thread.replies.length > 0 && (
                <ul className="ml-4 space-y-4 border-l-2 border-slate-200 dark:border-white/10 pl-4 sm:ml-12">
                  {thread.replies.map((reply) => (
                    <li key={reply.id}>
                      <CommentItem
                        comment={reply}
                        highlighted={reply.id === linkedId}
                        viewer={viewer ?? null}
                        onEdit={(body) => handleEdit(reply.id, body)}
                        onDelete={() => handleDelete(reply.id)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {failed && (
        <p role="alert" className="text-sm text-slate-600 dark:text-slate-400">
          Couldn’t load comments.{" "}
          <button
            type="button"
            onClick={() => {
              if (threads) {
                void loadMore();
              } else {
                setFailed(false);
                setAttempt((n) => n + 1);
              }
            }}
            className="font-medium text-brand-600 dark:text-brand-400 hover:underline"
          >
            Try again
          </button>
        </p>
      )}

      {threads && hasMore && !failed && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="w-full rounded-xl border border-slate-200 dark:border-white/10 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-white/5 transition-colors disabled:opacity-50"
        >
          {loadingMore ? "Loading…" : "Load more comments"}
        </button>
      )}
    </section>
  );
}
