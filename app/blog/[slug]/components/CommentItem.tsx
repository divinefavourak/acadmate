"use client";

import { useState } from "react";
import { InitialAvatar } from "@/app/components/InitialAvatar";
import { setCommentReaction } from "@/features/blog/api";
import type { BlogReply, Viewer } from "@/features/blog/types";
import { timeAgo } from "@/lib/timeAgo";
import { CommentForm } from "./CommentForm";
import { ReportForm } from "./ReportForm";
import { ReactionBar } from "./ReactionBar";

const ACTION =
  "text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors disabled:opacity-50";

/** One comment or reply. `onReply` is left out for replies: threads are one level deep. */
export function CommentItem({
  comment,
  viewer,
  highlighted = false,
  onReply,
  onEdit,
  onDelete,
}: {
  comment: BlogReply;
  viewer: Viewer | null;
  /** The reader followed a link to this comment. */
  highlighted?: boolean;
  onReply?: (body: string) => Promise<void>;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"view" | "reply" | "edit" | "confirm-delete" | "report">("view");
  const [reported, setReported] = useState(false);
  // Kept here because editing unmounts the reaction bar.
  const [reactions, setReactions] = useState(comment.reactions);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  if (comment.deleted) {
    return (
      <div id={`comment-${comment.id}`} className="scroll-mt-28 py-1 text-sm italic text-slate-500 dark:text-slate-400">
        Comment deleted
      </div>
    );
  }

  const isAuthor = !!viewer && viewer.id === comment.author?.id;
  const canDelete = isAuthor || viewer?.role === "ADMIN";

  async function handleDelete() {
    setDeleting(true);
    setError("");
    try {
      await onDelete();
      // A comment with replies stays mounted as a placeholder.
      setMode("view");
    } catch {
      setError("Couldn’t delete this comment. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      id={`comment-${comment.id}`}
      className={`scroll-mt-28 flex items-start gap-3 ${
        highlighted ? "-m-3 rounded-2xl bg-brand-500/10 p-3" : ""
      }`}
    >
      <InitialAvatar name={comment.author?.name ?? null} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 break-words">
            {comment.author?.name ?? "Anonymous"}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {timeAgo(comment.createdAt)}
            {comment.editedAt && " (edited)"}
          </span>
        </div>

        {mode === "edit" ? (
          <CommentForm
            label="Edit your comment"
            submitLabel="Save"
            initialBody={comment.body ?? ""}
            autoFocus
            onSubmit={async (body) => {
              await onEdit(body);
              setMode("view");
            }}
            onCancel={() => setMode("view")}
          />
        ) : (
          <>
            <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
              {comment.body}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ReactionBar
                compact
                initial={reactions}
                save={async (type) => {
                  const saved = await setCommentReaction(comment.id, type);
                  setReactions(saved);
                  return saved;
                }}
                label="React to this comment"
              />
              {mode === "confirm-delete" ? (
                <span className="inline-flex items-center gap-3 text-xs">
                  <span className="text-slate-700 dark:text-slate-300">Delete this comment?</span>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={deleting}
                    className="font-semibold text-red-600 dark:text-red-400 hover:underline disabled:opacity-50"
                  >
                    {deleting ? "Deleting…" : "Delete"}
                  </button>
                  <button type="button" onClick={() => setMode("view")} disabled={deleting} className={ACTION}>
                    Keep
                  </button>
                </span>
              ) : (
                <span className="inline-flex items-center gap-3">
                  {viewer && onReply && (
                    <button type="button" onClick={() => setMode("reply")} className={ACTION}>
                      Reply
                    </button>
                  )}
                  {isAuthor && (
                    <button type="button" onClick={() => setMode("edit")} className={ACTION}>
                      Edit
                    </button>
                  )}
                  {viewer &&
                    !isAuthor &&
                    (reported ? (
                      <span role="status" className="text-xs text-slate-500 dark:text-slate-400">
                        Reported. Thank you.
                      </span>
                    ) : (
                      <button type="button" onClick={() => setMode("report")} className={ACTION}>
                        Report
                      </button>
                    ))}
                  {canDelete && (
                    <button type="button" onClick={() => setMode("confirm-delete")} className={ACTION}>
                      Delete
                    </button>
                  )}
                </span>
              )}
            </div>
          </>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-500">
            {error}
          </p>
        )}

        {mode === "report" && (
          <ReportForm
            commentId={comment.id}
            onReported={() => {
              setReported(true);
              setMode("view");
            }}
            onCancel={() => setMode("view")}
          />
        )}

        {mode === "reply" && onReply && (
          <CommentForm
            label={`Reply to ${comment.author?.name ?? "this comment"}`}
            submitLabel="Reply"
            autoFocus
            onSubmit={async (body) => {
              await onReply(body);
              setMode("view");
            }}
            onCancel={() => setMode("view")}
          />
        )}
      </div>
    </div>
  );
}
