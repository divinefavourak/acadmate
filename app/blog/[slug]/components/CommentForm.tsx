"use client";

import { useState } from "react";
import { ApiError } from "@/lib/api/client";

const MAX_LENGTH = 2_000; // the API's limit

/** The text box for a new comment, a reply or an edit. */
export function CommentForm({
  label,
  submitLabel,
  initialBody = "",
  autoFocus = false,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  initialBody?: string;
  autoFocus?: boolean;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState(initialBody);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setError("");
    try {
      await onSubmit(trimmed);
      setBody("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Your session has ended. Copy your comment, then sign in again to post it.");
      } else if (err instanceof ApiError && err.status === 429) {
        setError("You’re posting too fast. Wait a minute and try again.");
      } else {
        setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn’t save your comment. Try again.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 dark:border-white/15 bg-white dark:bg-navy-900 transition-colors focus-within:border-brand-500 dark:focus-within:border-brand-400"
    >
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        readOnly={saving} // text typed now would be cleared once the save finishes
        placeholder={label}
        aria-label={label}
        rows={2}
        maxLength={MAX_LENGTH}
        autoFocus={autoFocus}
        className="block max-h-80 min-h-[4.5rem] w-full resize-none bg-transparent px-4 pt-3.5 text-base leading-relaxed placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none [field-sizing:content]"
      />
      {error && (
        <p role="alert" className="px-4 pb-1 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-3 px-3 pb-2 pt-1">
        {body.length > MAX_LENGTH - 300 && (
          <span className="mr-auto pl-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {MAX_LENGTH - body.length} characters left
          </span>
        )}
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:underline"
          >
            Cancel
          </button>
        )}
        <button type="submit" disabled={saving || !body.trim()} className="keycap keycap-small keycap-blue">
          {saving ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
