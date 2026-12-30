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
    <form onSubmit={handleSubmit} className="space-y-3">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        readOnly={saving} // text typed now would be cleared once the save finishes
        placeholder={label}
        aria-label={label}
        rows={3}
        maxLength={MAX_LENGTH}
        autoFocus={autoFocus}
        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 resize-y"
      />
      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={saving || !body.trim()}
          className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-600 hover:bg-brand-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
