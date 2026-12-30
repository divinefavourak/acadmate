"use client";

import { useState } from "react";
import { setCommentReaction } from "@/features/blog/api";
import type { BlogReply, Viewer } from "@/features/blog/types";
import { timeAgo } from "@/lib/timeAgo";
import { CommentForm } from "./CommentForm";
import { ReportForm } from "./ReportForm";
import { CommentAvatar } from "./CommentAvatar";
import { CommentReactions } from "./CommentReactions";
import { MoreMenu } from "./MoreMenu";

/** One comment or reply. `onReply` is left out for replies: threads are one level deep. */
export function CommentItem({
  comment,
  viewer,
  highlighted = false,
  hasReplies = false,
  onReply,
  onEdit,
  onDelete,
}: {
  comment: BlogReply;
  viewer: Viewer | null;
  /** The reader followed a link to this comment. */
  highlighted?: boolean;
  /** Draws the line down to the replies. */
  hasReplies?: boolean;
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
      <div
        id={`comment-${comment.id}`}
        className={`relative scroll-mt-28 flex items-center gap-3 ${hasReplies ? "thread-stem" : ""}`}
      >
        <span aria-hidden className="h-10 w-10 shrink-0 rounded-full border-2 border-dashed border-slate-300 dark:border-white/20" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Comment deleted</p>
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

  const { author } = comment;
  const bubble = highlighted
    ? "bg-amber-100 dark:bg-amber-400/20"
    : author?.isTeam
      ? "bg-brand-100/80 dark:bg-brand-500/20"
      : "bg-slate-100 dark:bg-white/[0.07]";

  return (
    <div id={`comment-${comment.id}`} className={`relative scroll-mt-28 flex items-start gap-3 ${hasReplies ? "thread-stem" : ""}`}>
      <CommentAvatar id={author?.id ?? comment.id} name={author?.name ?? null} avatarConfig={author?.avatarConfig} />
      <div className="min-w-0 flex-1 space-y-2">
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
            <div className={`w-fit max-w-full rounded-2xl rounded-tl-sm px-4 py-3 ${bubble}`}>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="break-words font-bold">{author?.name ?? "Anonymous"}</span>
                {author?.isTeam && (
                  <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">
                    Acadmate team
                  </span>
                )}
                {isAuthor && <span className="text-sm text-slate-600 dark:text-slate-300">You</span>}
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed text-slate-800 dark:text-slate-200">
                {comment.body}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-1">
              <CommentReactions
                initial={reactions}
                save={async (type) => {
                  const saved = await setCommentReaction(comment.id, type);
                  setReactions(saved);
                  return saved;
                }}
              />
              {viewer && onReply && (
                <button
                  type="button"
                  onClick={() => setMode("reply")}
                  className="h-8 rounded-full px-2.5 text-sm font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-white/10 transition-colors"
                >
                  Reply
                </button>
              )}
              <span className="text-sm text-slate-500 dark:text-slate-400">
                {timeAgo(comment.createdAt)}
                {comment.editedAt && " (edited)"}
              </span>
              <MoreMenu
                label={`More actions for ${author?.name ? `${author.name}’s` : "this"} comment`}
                actions={[
                  ...(isAuthor ? [{ label: "Edit", onSelect: () => setMode("edit") }] : []),
                  ...(viewer && !isAuthor && !reported ? [{ label: "Report", onSelect: () => setMode("report") }] : []),
                  ...(canDelete ? [{ label: "Delete", danger: true, onSelect: () => setMode("confirm-delete") }] : []),
                ]}
              />
              {reported && (
                <span role="status" className="text-sm text-slate-600 dark:text-slate-300">
                  Reported. Thank you.
                </span>
              )}
            </div>
          </>
        )}

        {mode === "confirm-delete" && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-red-50 dark:bg-red-500/15 px-4 py-3 text-sm">
            <span className="font-medium">Delete this comment?</span>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
            <button type="button" onClick={() => setMode("view")} disabled={deleting} className="font-semibold hover:underline">
              Keep
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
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
            label={`Reply to ${author?.name ?? "this comment"}`}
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
