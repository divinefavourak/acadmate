"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { apiClient, ApiError } from "@/lib/api/client";
import Loader from "@/app/components/Loader";
import ConfirmModal from "@/app/components/ConfirmModal";
import EmailComposer from "../components/EmailComposer";
import {
  AUDIENCE_LABEL,
  STATUS_CLASS,
  STATUS_LABEL,
  formatDateTime,
  totalRecipients,
  type CampaignDetail,
} from "../types";

const BTN =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const BTN_SECONDARY = `${BTN} border border-slate-700 text-slate-300 hover:bg-slate-800`;
const BTN_DANGER = `${BTN} border border-red-500/40 text-red-400 hover:bg-red-500/10`;

const REFRESH_MS = 20_000;

function body(c: CampaignDetail) {
  return JSON.stringify({
    subject: c.subject,
    preheader: c.preheader,
    body: c.body,
    audience: c.audience,
    blogPostId: c.blogPostId,
  });
}

export default function AdminEmailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    if (!id) return;
    apiClient<CampaignDetail>(`/api/admin/emails/${id}`)
      .then((c) => {
        setCampaign(c);
        setError("");
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn’t load this email."))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(load, [load]);

  if (loading) return <Loader className="py-24" />;
  if (error || !campaign) {
    return (
      <div className="text-center py-16 space-y-3">
        <p className="text-red-400">{error || "Email not found."}</p>
        <Link href="/admin/emails" className="text-brand-400 hover:text-brand-300 text-sm font-medium">
          Back to emails
        </Link>
      </div>
    );
  }

  if (campaign.status === "DRAFT") {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold tracking-tight">Edit draft</h1>
        <EmailComposer campaign={campaign} onSent={load} />
      </div>
    );
  }

  return <Progress campaign={campaign} reload={load} onDeleted={() => router.push("/admin/emails")} />;
}

/** A sent (or sending) email: progress, pause/resume/stop, and what it looked like. */
function Progress({
  campaign,
  reload,
  onDeleted,
}: {
  campaign: CampaignDetail;
  reload: () => void;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<"cancel" | "delete" | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);

  const { counts, status } = campaign;
  const total = totalRecipients(counts);
  const done = total - counts.PENDING;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const active = status === "SENDING" || status === "PAUSED";

  // Keep the numbers moving while it sends.
  useEffect(() => {
    if (status !== "SENDING") return;
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [status, reload]);

  useEffect(() => {
    apiClient<{ subject: string; html: string }>("/api/admin/emails/preview", { method: "POST", body: body(campaign) })
      .then(setPreview)
      .catch((err) =>
        setPreview({
          subject: "",
          html: `<p style="font-family:sans-serif;padding:24px;color:#64748b">Can’t show this email: ${
            err instanceof ApiError ? err.message : "the preview failed."
          }</p>`,
        }),
      );
    // The content of a sent email never changes; render it once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign.id]);

  async function act(action: "pause" | "resume" | "cancel" | "delete") {
    if (busy) return;
    setBusy(action);
    setMessage("");
    try {
      if (action === "delete") {
        await apiClient(`/api/admin/emails/${campaign.id}`, { method: "DELETE" });
        onDeleted();
        return;
      }
      await apiClient(`/api/admin/emails/${campaign.id}/${action}`, { method: "POST" });
      reload();
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "That didn’t work. Try again.");
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function copyToDraft() {
    if (busy) return;
    setBusy("copy");
    setMessage("");
    try {
      const copy = await apiClient<{ id: string }>("/api/admin/emails", { method: "POST", body: body(campaign) });
      router.push(`/admin/emails/${copy.id}`);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Couldn’t copy this email.");
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/admin/emails" className="text-sm text-slate-400 hover:text-white">
          ← Emails
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight min-w-0 break-words">{campaign.subject}</h1>
          <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>
        </div>
        <p className="text-sm text-slate-400">
          To {AUDIENCE_LABEL[campaign.audience].toLowerCase()}
          {campaign.startedAt && ` · started ${formatDateTime(campaign.startedAt)}`}
          {campaign.finishedAt && ` · ${status === "CANCELLED" ? "stopped" : "finished"} ${formatDateTime(campaign.finishedAt)}`}
        </p>
      </div>

      <section className="glass-panel rounded-2xl p-5 space-y-5">
        <div>
          <div className="flex justify-between text-sm mb-2">
            <span className="font-medium">
              {counts.SENT.toLocaleString()} of {total.toLocaleString()} sent
            </span>
            <span className="text-slate-400">{pct}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-gradient-to-r from-brand-500 to-emerald-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ["Sent", counts.SENT, "text-emerald-400"],
            ["Waiting", counts.PENDING, "text-brand-400"],
            ["Failed", counts.FAILED, "text-red-400"],
            ["Skipped", counts.SKIPPED, "text-slate-400"],
          ].map(([label, n, cls]) => (
            <div key={label as string} className="rounded-xl bg-slate-900/50 border border-slate-800 p-3">
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className={`text-xl font-bold ${cls}`}>{(n as number).toLocaleString()}</dd>
            </div>
          ))}
        </dl>

        <p className="text-xs text-slate-500">
          {status === "SENDING" &&
            "Emails go out every 15 minutes between 7am and 9pm, within the daily limit set on the Emails page. This page refreshes itself. "}
          {status === "PAUSED" && "Paused. Nobody else gets it until you resume. "}
          Skipped means the student turned these emails off, or their account was deleted, before their turn came.
          {counts.FAILED > 0 && " Failed sends usually mean the address doesn’t accept mail; they aren’t retried."}
        </p>

        {message && <p className="px-4 py-3 rounded-xl text-sm bg-red-500/10 border border-red-500/30 text-red-300">{message}</p>}

        <div className="flex flex-wrap gap-3">
          {status === "SENDING" && (
            <button onClick={() => act("pause")} disabled={busy !== null} className={BTN_SECONDARY}>
              {busy === "pause" ? "Pausing…" : "Pause"}
            </button>
          )}
          {status === "PAUSED" && (
            <button onClick={() => act("resume")} disabled={busy !== null} className={BTN_SECONDARY}>
              {busy === "resume" ? "Resuming…" : "Resume"}
            </button>
          )}
          {active && (
            <button onClick={() => setConfirm("cancel")} disabled={busy !== null} className={BTN_DANGER}>
              Stop sending
            </button>
          )}
          <button onClick={copyToDraft} disabled={busy !== null} className={BTN_SECONDARY}>
            {busy === "copy" ? "Copying…" : "Copy to a new draft"}
          </button>
          {!active && (
            <button onClick={() => setConfirm("delete")} disabled={busy !== null} className={`${BTN_DANGER} ml-auto`}>
              Delete
            </button>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">The email</h2>
        <div className="rounded-xl border border-slate-700 overflow-hidden bg-white max-w-3xl">
          {preview ? (
            <iframe
              title="Email preview"
              srcDoc={`<base target="_blank">${preview.html}`}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              className="w-full h-[70vh] bg-white"
            />
          ) : (
            <Loader className="py-16" />
          )}
        </div>
      </section>

      <ConfirmModal
        open={confirm === "cancel"}
        title="Stop sending this email?"
        message={`${counts.PENDING.toLocaleString()} ${counts.PENDING === 1 ? "student hasn’t" : "students haven’t"} got it yet and won’t. You can’t restart it, but you can copy it to a new draft.`}
        confirmLabel="Stop sending"
        tone="danger"
        loading={busy === "cancel"}
        onConfirm={() => act("cancel")}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmModal
        open={confirm === "delete"}
        title="Delete this email’s record?"
        message="Students who got it keep it. This only removes it, and its send history, from this list."
        confirmLabel="Delete"
        tone="danger"
        loading={busy === "delete"}
        onConfirm={() => act("delete")}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
