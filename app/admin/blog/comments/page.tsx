"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Loader from "@/app/components/Loader";
import { deleteComment, dismissReports, listAllComments } from "@/features/blog/api";
import { REPORT_REASONS, type AdminComment } from "@/features/blog/types";
import { ApiError } from "@/lib/api/client";
import { timeAgo } from "@/lib/timeAgo";

const PAGE_SIZE = 20;

type Filter = "all" | "reported";

export default function AdminBlogCommentsPage() {
  return (
    <Suspense fallback={<Loader className="py-16" />}>
      <Comments />
    </Suspense>
  );
}

function Comments() {
  const searchParams = useSearchParams();
  // Keyed so switching filter starts again from the first page.
  const filter: Filter = searchParams.get("filter") === "reported" ? "reported" : "all";
  return <CommentList key={filter} filter={filter} />;
}

function CommentList({ filter }: { filter: Filter }) {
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
      return listAllComments({ limit: PAGE_SIZE, offset: at, filter })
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
    [filter],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  async function handleDismiss(c: AdminComment) {
    setBusyId(c.id);
    setError("");
    try {
      await dismissReports(c.id);
      const leavesList = filter === "reported" && comments.length === 1;
      await load(leavesList ? Math.max(0, offset - PAGE_SIZE) : offset);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not dismiss the reports.");
    } finally {
      setBusyId(null);
    }
  }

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

      <nav aria-label="Filter comments" className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl w-fit">
        {(["all", "reported"] as const).map((f) => (
          <Link
            key={f}
            href={f === "all" ? "/admin/blog/comments" : "/admin/blog/comments?filter=reported"}
            aria-current={filter === f ? "page" : undefined}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors capitalize ${
              filter === f
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            {f}
          </Link>
        ))}
      </nav>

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
        !error && <div className="glass-panel rounded-2xl py-16 text-center text-slate-500">{filter === "reported" ? "No open reports." : "No comments yet."}</div>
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
              {c.reports.length > 0 && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs space-y-1">
                  <p className="font-semibold text-red-600 dark:text-red-300">
                    {c.reports.length} open {c.reports.length === 1 ? "report" : "reports"}
                  </p>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                    {c.reports.map((r) => (
                      <li key={r.id} className="break-words">
                        {REPORT_REASONS.find((x) => x.value === r.reason)?.label}, from {r.reporter.name ?? "Anonymous"}
                        {r.note && `: ${r.note}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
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
                {c.reports.length > 0 && (
                  <button
                    onClick={() => handleDismiss(c)}
                    disabled={busyId === c.id}
                    className="ml-auto shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                  >
                    Dismiss reports
                  </button>
                )}
                <button
                  onClick={() => handleDelete(c)}
                  disabled={busyId === c.id}
                  className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                >
                  Delete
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
