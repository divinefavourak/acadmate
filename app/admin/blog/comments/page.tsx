"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Loader from "@/app/components/Loader";
import { deleteComment, listAllComments } from "@/features/blog/api";
import type { AdminComment } from "@/features/blog/types";
import { ApiError } from "@/lib/api/client";
import { timeAgo } from "@/lib/timeAgo";

const PAGE_SIZE = 20;

export default function AdminBlogCommentsPage() {
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const latest = useRef(0); // only the newest request may change the page

  const load = useCallback(
    (at: number) => {
      const request = ++latest.current;
      return listAllComments({ limit: PAGE_SIZE, offset: at })
        .then((data) => {
          if (request !== latest.current) return;
          setError("");
          setComments(data.comments);
          setTotal(data.total);
          setOffset(at);
        })
        .catch((err) => {
          if (request !== latest.current) return;
          setError(err instanceof ApiError ? err.message : "Could not load comments.");
        })
        .finally(() => setLoading(false));
    },
    [],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  async function handleDelete(c: AdminComment) {
    if (!confirm(`Delete this comment by ${c.author.name ?? "Anonymous"}? This cannot be undone.`)) return;
    setBusyId(c.id);
    setError("");
    try {
      await deleteComment(c.id);
      // The last one on a page: step back rather than show an empty page.
      await load(comments.length === 1 ? Math.max(0, offset - PAGE_SIZE) : offset);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the comment.");
    } finally {
      setBusyId(null);
    }
  }

  const pageButton =
    "px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/blog" className="text-sm text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
          ← All posts
        </Link>
        <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight">Blog comments</h1>
        <p className="text-slate-500 dark:text-slate-400 mt-1 text-sm">
          {loading ? "Newest first." : `${total.toLocaleString()} in total, newest first.`}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300 text-sm"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="glass-panel rounded-2xl">
          <Loader className="py-16" />
        </div>
      ) : comments.length === 0 ? (
        !error && <div className="glass-panel rounded-2xl py-16 text-center text-slate-500">No comments yet.</div>
      ) : (
        <ul className="grid gap-3">
          {comments.map((c) => (
            <li key={c.id} className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  {c.author.name ?? "Anonymous"}
                </span>
                <span>
                  {timeAgo(c.createdAt)}
                  {c.editedAt && " (edited)"}
                </span>
                {c.parentId && <span>Reply</span>}
              </div>
              <p className="text-sm whitespace-pre-wrap break-words">{c.body}</p>
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800/60">
                {c.post.publishedAt ? (
                  <Link
                    href={`/blog/${c.post.slug}#comments`}
                    className="min-w-0 truncate text-xs text-brand-600 dark:text-brand-400 hover:underline"
                  >
                    {c.post.title}
                  </Link>
                ) : (
                  <span className="min-w-0 truncate text-xs text-slate-500">{c.post.title} (unpublished)</span>
                )}
                <button
                  onClick={() => handleDelete(c)}
                  disabled={busyId === c.id}
                  className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                >
                  {busyId === c.id ? "Deleting…" : "Delete"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between">
          <button onClick={() => load(offset - PAGE_SIZE)} disabled={offset === 0} className={pageButton}>
            Newer
          </button>
          <button onClick={() => load(offset + PAGE_SIZE)} disabled={offset + PAGE_SIZE >= total} className={pageButton}>
            Older
          </button>
        </div>
      )}
    </div>
  );
}
