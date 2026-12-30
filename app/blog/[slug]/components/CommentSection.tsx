"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createComment, deleteComment, editComment, getViewer, listComments } from "@/features/blog/api";
import type { BlogReply, BlogThread, Viewer } from "@/features/blog/types";
import { CommentAvatar } from "./CommentAvatar";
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
  const [nextCursor, setNextCursor] = useState<string | null>(null);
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
    listComments(slug, { limit: PAGE_SIZE, focus })
      .then((page) => {
        if (cancelled) return;
        setThreads(page.focused ? [page.focused, ...page.comments] : page.comments);
        setPinnedId(page.focused?.id ?? null);
        setLinkedId(focus);
        setTotal(page.total);
        setNextCursor(page.nextCursor);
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
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setFailed(false);
    try {
      const page = await listComments(slug, { limit: PAGE_SIZE, cursor: nextCursor });
      // The pinned thread turns up again on the page it really belongs to.
      setThreads((prev) => [...(prev ?? []), ...page.comments.filter((t) => t.id !== pinnedId)]);
      setTotal(page.total);
      setNextCursor(page.nextCursor);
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
    <section id="comments" aria-labelledby="comments-heading" className="mt-16 scroll-mt-28 space-y-7">
      <h2 id="comments-heading" className="flex items-center gap-3 font-display text-3xl font-bold tracking-tight">
        Comments
        {threads && total > 0 && (
          <span className="rounded-full bg-amber-400 px-3 py-0.5 text-lg tabular-nums text-navy-900">{total}</span>
        )}
      </h2>

      {viewer === null && (
        <div className="flex flex-col items-start justify-between gap-4 rounded-3xl bg-navy-900 px-6 py-5 text-white dark:bg-white/[0.07] sm:flex-row sm:items-center">
          <p className="text-lg font-semibold leading-snug">Got a question or a tip? Add it to the discussion.</p>
          <Link href={loginHref} className="keycap keycap-small keycap-gold shrink-0 [--focus:white]">
            Sign in to comment
          </Link>
        </div>
      )}
      {viewer && threads && (
        <div className="flex items-start gap-3">
          <CommentAvatar id={viewer.id} name={viewer.name} avatarConfig={viewer.studentProfile?.avatarConfig} />
          <CommentForm
            label="Ask a question or share a tip"
            submitLabel="Post comment"
            onSubmit={(body) => handleCreate(body)}
          />
        </div>
      )}

      {!threads && !failed && (
        <div role="status" aria-label="Loading comments" className="space-y-6 motion-safe:animate-pulse">
          {["w-3/4", "w-1/2"].map((width) => (
            <div key={width} className="flex gap-3">
              <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-white/10" />
              <div className={`h-20 rounded-2xl rounded-tl-sm bg-slate-100 dark:bg-white/[0.07] ${width}`} />
            </div>
          ))}
        </div>
      )}

      {threads?.length === 0 && (
        <p className="rounded-3xl border-2 border-dashed border-slate-200 dark:border-white/15 px-6 py-10 text-center">
          <span className="block font-display text-xl font-bold">No comments yet</span>
          <span className="mt-1 block text-slate-600 dark:text-slate-400">Yours could start the discussion.</span>
        </p>
      )}

      {threads && threads.length > 0 && (
        <ul className="space-y-8">
          {threads.map((thread) => (
            <li key={thread.id}>
              <CommentItem
                comment={thread}
                hasReplies={thread.replies.length > 0}
                highlighted={thread.id === linkedId}
                viewer={viewer ?? null}
                onReply={(body) => handleCreate(body, thread.id)}
                onEdit={(body) => handleEdit(thread.id, body)}
                onDelete={() => handleDelete(thread.id)}
              />
              {thread.replies.length > 0 && (
                <ul className="reply-thread ml-[19px]">
                  {thread.replies.map((reply) => (
                    <li key={reply.id} className="relative pl-7 pt-5 sm:pl-[33px]">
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

      {threads && nextCursor && !failed && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="keycap keycap-small mx-auto flex"
        >
          {loadingMore ? "Loading…" : "Load more comments"}
        </button>
      )}
    </section>
  );
}
