"use client";

import { useState } from "react";
import { reportComment } from "@/features/blog/api";
import { REPORT_REASONS, type ReportReason } from "@/features/blog/types";
import { ApiError } from "@/lib/api/client";

/** Asks why a comment is being reported, then sends it to the admins. */
export function ReportForm({
  commentId,
  onReported,
  onCancel,
}: {
  commentId: string;
  onReported: () => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason || saving) return;
    setSaving(true);
    setError("");
    try {
      await reportComment(commentId, reason, note.trim() || undefined);
      onReported();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Your session has ended. Sign in again to report this.");
      } else if (err instanceof ApiError && err.status === 429) {
        setError("You’re reporting too fast. Wait a minute and try again.");
      } else {
        setError(err instanceof ApiError && err.status < 500 ? err.message : "Couldn’t send your report. Try again.");
      }
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-xl border border-slate-200 dark:border-white/10 p-4 text-sm"
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 font-semibold">What’s wrong with this comment?</legend>
        {REPORT_REASONS.map(({ value, label }) => (
          <label key={value} className="flex items-center gap-2">
            <input
              type="radio"
              name={`report-${commentId}`}
              checked={reason === value}
              onChange={() => setReason(value)}
              className="accent-brand-600"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <input
        type="text"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="Anything to add? (optional)"
        aria-label="Anything to add? (optional)"
        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500"
      />
      {error && (
        <p role="alert" className="text-red-500">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-xl font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!reason || saving}
          className="px-4 py-2 rounded-xl font-semibold bg-brand-600 hover:bg-brand-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? "Sending…" : "Send report"}
        </button>
      </div>
    </form>
  );
}
