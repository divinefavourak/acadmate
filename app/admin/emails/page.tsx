"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiClient, ApiError } from "@/lib/api/client";
import Loader from "@/app/components/Loader";
import {
  AUDIENCE_LABEL,
  STATUS_CLASS,
  STATUS_LABEL,
  formatDateTime,
  totalRecipients,
  type CampaignListResponse,
} from "./types";

// What a personal Gmail account can send in a day, roughly. Workspace allows about 2,000.
const GMAIL_PERSONAL_DAILY = 500;

export default function AdminEmailsPage() {
  const [data, setData] = useState<CampaignListResponse | null>(null);
  const [error, setError] = useState("");
  const [limitInput, setLimitInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");

  useEffect(() => {
    apiClient<CampaignListResponse>("/api/admin/emails")
      .then((d) => {
        setData(d);
        setLimitInput(String(d.dailyLimit));
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn’t load emails."));
  }, []);

  const limit = Number(limitInput);
  const limitValid = data ? Number.isInteger(limit) && limit >= 0 && limit <= data.maxDailyLimit : false;

  async function saveLimit(e: React.FormEvent) {
    e.preventDefault();
    if (!data || !limitValid || saving) return;
    setSaving(true);
    setSaved("");
    try {
      const r = await apiClient<{ dailyLimit: number }>("/api/admin/emails/settings", {
        method: "PATCH",
        body: JSON.stringify({ dailyLimit: limit }),
      });
      setData({ ...data, dailyLimit: r.dailyLimit });
      setSaved(`Saved. Up to ${r.dailyLimit.toLocaleString()} a day.`);
    } catch (err) {
      setSaved(err instanceof ApiError ? err.message : "Couldn’t save.");
    } finally {
      setSaving(false);
    }
  }

  if (error) return <p className="text-red-400 py-16 text-center">{error}</p>;
  if (!data) return <Loader className="py-24" />;

  const overCap = data.dailyLimit + data.reminderDailyLimit > GMAIL_PERSONAL_DAILY;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Emails</h1>
          <p className="text-slate-400 mt-1 max-w-2xl">
            Write to students yourself: news, announcements, or a blog post you want everyone to read. Study letters
            still go out on their own (Settings); a student who gets one of these won’t get a letter that week.
          </p>
        </div>
        <Link
          href="/admin/emails/new"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-brand-600 hover:bg-brand-500 text-white"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 5v14M5 12h14"/></svg>
          New email
        </Link>
      </div>

      {!data.mailReady && (
        <p className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-sm">
          Email isn’t configured on the server (Gmail API settings are missing), so nothing will send.
        </p>
      )}

      <section className="glass-panel rounded-2xl p-5 space-y-3">
        <h2 className="font-semibold">Daily limit</h2>
        <p className="text-sm text-slate-400">
          Sending is spread out: every 15 minutes from 7am to 9pm, never more than this many in 24 hours across all
          emails. A big list takes a few days. In the last 24 hours:{" "}
          <strong className="text-slate-200">{data.sentLast24h.toLocaleString()}</strong> sent.
        </p>
        <form onSubmit={saveLimit} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="daily-limit" className="text-xs text-slate-500 block mb-1">
              Emails per day
            </label>
            <input
              id="daily-limit"
              type="number"
              min={0}
              max={data.maxDailyLimit}
              value={limitInput}
              onChange={(e) => {
                setLimitInput(e.target.value);
                setSaved("");
              }}
              className="w-32 px-3 py-2 rounded-xl bg-slate-900/60 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            />
          </div>
          <button
            type="submit"
            disabled={!limitValid || saving || limit === data.dailyLimit}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-brand-600 hover:bg-brand-500 text-white disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
          {saved && <span className="text-sm text-slate-400">{saved}</span>}
        </form>
        {overCap && (
          <p className="text-sm text-amber-400">
            With study letters (up to {data.reminderDailyLimit} a day) that’s more than a personal Gmail account sends
            in a day (about {GMAIL_PERSONAL_DAILY}). Sends past Gmail’s cap wait for the next run, and password
            resets could fail in the meantime, so keep the total under it.
          </p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">All emails</h2>
        {data.campaigns.length === 0 ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
            Nothing yet.{" "}
            <Link href="/admin/emails/new" className="text-brand-400 hover:text-brand-300 font-medium">
              Write your first email
            </Link>
            .
          </div>
        ) : (
          <ul className="space-y-2">
            {data.campaigns.map((c) => {
              const total = totalRecipients(c.counts);
              return (
                <li key={c.id}>
                  <Link
                    href={`/admin/emails/${c.id}`}
                    className="glass-panel rounded-2xl p-4 flex flex-wrap items-center gap-x-4 gap-y-2 hover:border-brand-500/40 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold truncate">{c.subject}</p>
                      <p className="text-xs text-slate-500">
                        {AUDIENCE_LABEL[c.audience]}
                        {c.blogPost && ` · post: ${c.blogPost.title}`}
                        {" · "}
                        {formatDateTime(c.startedAt ?? c.createdAt)}
                      </p>
                    </div>
                    {c.status !== "DRAFT" && (
                      <span className="text-sm text-slate-400 tabular-nums">
                        {c.counts.SENT.toLocaleString()} / {total.toLocaleString()} sent
                      </span>
                    )}
                    <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${STATUS_CLASS[c.status]}`}>
                      {STATUS_LABEL[c.status]}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
