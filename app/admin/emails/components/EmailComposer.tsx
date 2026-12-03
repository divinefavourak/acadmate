"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiClient, ApiError } from "@/lib/api/client";
import MarkdownEditor from "@/app/components/MarkdownEditor";
import ConfirmModal from "@/app/components/ConfirmModal";
import {
  AUDIENCE_LABEL,
  type CampaignDetail,
  type CampaignDraft,
  type CampaignListResponse,
  type EmailAudience,
} from "../types";

interface PostOption {
  id: string;
  title: string;
  publishedAt: string | null;
}

const FIELD =
  "w-full px-4 py-3 rounded-xl bg-slate-900/60 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/50";
const BTN =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const BTN_PRIMARY = `${BTN} bg-brand-600 hover:bg-brand-500 text-white`;
const BTN_SECONDARY = `${BTN} border border-slate-700 text-slate-300 hover:bg-slate-800`;

const PREVIEW_DELAY_MS = 600;

function toDraft(c?: CampaignDetail | null, postId?: string | null): CampaignDraft {
  return {
    subject: c?.subject ?? "",
    preheader: c?.preheader ?? "",
    body: c?.body ?? "Hi {{first_name}},\n\n",
    audience: c?.audience ?? "ALL",
    blogPostId: c?.blogPostId ?? postId ?? null,
  };
}

function payload(d: CampaignDraft) {
  return JSON.stringify({ ...d, preheader: d.preheader.trim() || null, blogPostId: d.blogPostId || null });
}

/** Why this draft can't be saved yet, or null. Mirrors the API's checks. */
function problem(d: CampaignDraft): string | null {
  if (!d.subject.trim()) return "Add a subject line.";
  const body = d.body.replace(/hi \{\{\s*first_name\s*\}\},?/i, "").trim();
  if (!body && !d.blogPostId) return "Write a message or pick a blog post to send.";
  return null;
}

/**
 * Write an email to students, or send a blog post to them. The right-hand
 * pane is the real email, rendered by the API exactly as it will be sent.
 */
export default function EmailComposer({
  campaign,
  initialPostId,
  onSent,
}: {
  campaign?: CampaignDetail | null;
  initialPostId?: string | null;
  /** After a successful send. Defaults to opening the email's progress page. */
  onSent?: (id: string) => void;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<CampaignDraft>(() => toDraft(campaign, initialPostId));
  const [id, setId] = useState<string | null>(campaign?.id ?? null);
  const [dirty, setDirty] = useState(!campaign);
  const [posts, setPosts] = useState<PostOption[]>([]);
  const [sizes, setSizes] = useState<Record<EmailAudience, number> | null>(null);
  const [limits, setLimits] = useState<Pick<CampaignListResponse, "dailyLimit" | "mailReady"> | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | "send" | null>(null);
  const [uploading, setUploading] = useState(0);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const previewSeq = useRef(0);

  useEffect(() => {
    apiClient<{ posts: PostOption[] }>("/api/admin/blog?limit=50")
      .then((r) => {
        const published = r.posts.filter((p) => p.publishedAt && new Date(p.publishedAt) <= new Date());
        setPosts(published);
        // Opened from Admin → Blog with a post: start with its title as the subject.
        const linked = !campaign && initialPostId ? published.find((p) => p.id === initialPostId) : undefined;
        if (linked) setDraft((d) => (d.subject.trim() ? d : { ...d, subject: linked.title }));
      })
      .catch(() => setPosts([]));
    apiClient<Record<EmailAudience, number>>("/api/admin/emails/audience").then(setSizes).catch(() => setSizes(null));
    apiClient<CampaignListResponse>("/api/admin/emails")
      .then((r) => setLimits({ dailyLimit: r.dailyLimit, mailReady: r.mailReady }))
      .catch(() => setLimits(null));
    // Loads once per composer; a different draft mounts a new composer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render the preview a moment after typing stops. Only the newest answer is shown.
  useEffect(() => {
    const seq = ++previewSeq.current;
    const timer = setTimeout(() => {
      apiClient<{ subject: string; html: string }>("/api/admin/emails/preview", { method: "POST", body: payload(draft) })
        .then((r) => {
          if (seq !== previewSeq.current) return;
          setPreview(r);
          setPreviewError("");
        })
        .catch((err) => {
          if (seq !== previewSeq.current) return;
          setPreviewError(err instanceof ApiError ? err.message : "Couldn’t render the preview.");
        });
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  const update = useCallback((patch: Partial<CampaignDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
    setMessage(null);
  }, []);

  const setBody = useCallback(
    (next: string | ((prev: string) => string)) => {
      setDraft((d) => ({ ...d, body: typeof next === "function" ? next(d.body) : next }));
      setDirty(true);
      setMessage(null);
    },
    [],
  );

  function pickPost(postId: string) {
    const post = posts.find((p) => p.id === postId);
    // A new post fills an empty subject with its title; the admin can change it.
    update({ blogPostId: postId || null, ...(post && !draft.subject.trim() ? { subject: post.title } : {}) });
  }

  /** Saves if needed and returns the id. Throws with a readable message. */
  async function save(): Promise<string> {
    const p = problem(draft);
    if (p) throw new Error(p);
    if (id && !dirty) return id;
    const saved = id
      ? await apiClient<{ id: string }>(`/api/admin/emails/${id}`, { method: "PATCH", body: payload(draft) })
      : await apiClient<{ id: string }>("/api/admin/emails", { method: "POST", body: payload(draft) });
    setId(saved.id);
    setDirty(false);
    return saved.id;
  }

  function errorText(err: unknown, fallback: string) {
    return err instanceof ApiError || err instanceof Error ? err.message : fallback;
  }

  async function handleSave() {
    if (busy) return;
    setBusy("save");
    setMessage(null);
    try {
      await save();
      setMessage({ tone: "ok", text: "Draft saved. Find it any time under Emails." });
    } catch (err) {
      setMessage({ tone: "error", text: errorText(err, "Couldn’t save the draft.") });
    } finally {
      setBusy(null);
    }
  }

  async function handleTest() {
    if (busy) return;
    setBusy("test");
    setMessage(null);
    try {
      const r = await apiClient<{ to: string }>("/api/admin/emails/test", { method: "POST", body: payload(draft) });
      setMessage({ tone: "ok", text: `Test sent to ${r.to}. Check that inbox (and its spam folder).` });
    } catch (err) {
      setMessage({ tone: "error", text: errorText(err, "Couldn’t send the test.") });
    } finally {
      setBusy(null);
    }
  }

  function askToSend() {
    const p = problem(draft);
    if (p) {
      setMessage({ tone: "error", text: p });
      return;
    }
    setConfirmOpen(true);
  }

  async function handleSend() {
    if (busy) return;
    setBusy("send");
    setMessage(null);
    try {
      const savedId = await save();
      await apiClient(`/api/admin/emails/${savedId}/send`, { method: "POST" });
      setConfirmOpen(false);
      if (onSent) onSent(savedId);
      else router.push(`/admin/emails/${savedId}`);
    } catch (err) {
      setConfirmOpen(false);
      setMessage({ tone: "error", text: errorText(err, "Couldn’t start sending.") });
    } finally {
      setBusy(null);
    }
  }

  const audienceSize = sizes?.[draft.audience];
  const days = audienceSize && limits?.dailyLimit ? Math.ceil(audienceSize / limits.dailyLimit) : null;

  return (
    <div className="space-y-6">
      {limits?.mailReady === false && (
        <p className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-sm">
          Email isn’t configured on the server (Gmail API settings are missing), so nothing will send.
        </p>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="space-y-5 min-w-0">
          <fieldset>
            <legend className="text-sm font-medium mb-2">Send to</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(["ALL", "FREE", "PREMIUM"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => update({ audience: a })}
                  aria-pressed={draft.audience === a}
                  className={`px-3 py-2.5 rounded-xl border text-sm text-left transition-colors ${
                    draft.audience === a
                      ? "border-brand-500 bg-brand-500/10 text-white"
                      : "border-slate-700 text-slate-400 hover:border-slate-500"
                  }`}
                >
                  <span className="block font-semibold">{AUDIENCE_LABEL[a]}</span>
                  <span className="block text-xs text-slate-500">
                    {sizes ? `${sizes[a].toLocaleString()} ${sizes[a] === 1 ? "person" : "people"}` : "…"}
                  </span>
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              Students who turned these emails off are left out automatically.
            </p>
          </fieldset>

          <div>
            <label htmlFor="email-post" className="text-sm font-medium block mb-1">
              Blog post <span className="text-slate-500 font-normal">(optional)</span>
            </label>
            <select
              id="email-post"
              value={draft.blogPostId ?? ""}
              onChange={(e) => pickPost(e.target.value)}
              className={FIELD}
            >
              <option value="">No post, just my message</option>
              {/* A saved post that's no longer in the published list still shows. */}
              {draft.blogPostId && !posts.some((p) => p.id === draft.blogPostId) && (
                <option value={draft.blogPostId}>{campaign?.blogPost?.title ?? "Selected post"}</option>
              )}
              {posts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 mt-1">
              Shows the post as a card under your message, with its cover image and a “Read the full post” button.
            </p>
          </div>

          <div>
            <label htmlFor="email-subject" className="text-sm font-medium block mb-1">
              Subject
            </label>
            <input
              id="email-subject"
              value={draft.subject}
              maxLength={150}
              onChange={(e) => update({ subject: e.target.value })}
              placeholder="e.g. Post-UTME forms are out: what to do this week"
              className={`${FIELD} text-lg`}
            />
          </div>

          <div>
            <label htmlFor="email-preheader" className="text-sm font-medium block mb-1">
              Inbox preview <span className="text-slate-500 font-normal">(optional)</span>
            </label>
            <input
              id="email-preheader"
              value={draft.preheader}
              maxLength={200}
              onChange={(e) => update({ preheader: e.target.value })}
              placeholder="The grey line inboxes show after the subject"
              className={FIELD}
            />
          </div>

          <div>
            <MarkdownEditor
              value={draft.body}
              onChange={setBody}
              folder="blog"
              label="Message"
              rows={14}
              placeholder={"Hi {{first_name}},\n\nWrite your message. **Bold**, [links](https://…), lists and tables all work."}
              onError={(text) => setMessage({ tone: "error", text })}
              onUploadingChange={setUploading}
            />
            <p className="text-xs text-slate-500 mt-1">
              <code className="text-slate-400">{"{{first_name}}"}</code> becomes each student’s first name (or “there”
              if we don’t have one). Works in the subject too.
            </p>
          </div>

          {message && (
            <p
              role="status"
              className={`px-4 py-3 rounded-xl text-sm ${
                message.tone === "ok"
                  ? "bg-emerald-500/10 border border-emerald-500/30 text-emerald-300"
                  : "bg-red-500/10 border border-red-500/30 text-red-300"
              }`}
            >
              {message.text}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button onClick={askToSend} disabled={busy !== null || uploading > 0} className={BTN_PRIMARY}>
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
              {audienceSize !== undefined ? `Send to ${audienceSize.toLocaleString()}` : "Send"}
            </button>
            <button onClick={handleTest} disabled={busy !== null || uploading > 0} className={BTN_SECONDARY}>
              {busy === "test" ? "Sending test…" : "Send a test to me"}
            </button>
            <button onClick={handleSave} disabled={busy !== null || uploading > 0 || (!!id && !dirty)} className={BTN_SECONDARY}>
              {busy === "save" ? "Saving…" : id && !dirty ? "Saved" : "Save draft"}
            </button>
            <Link href="/admin/emails" className="text-sm text-slate-400 hover:text-white ml-auto">
              Back to emails
            </Link>
          </div>
        </div>

        <div className="min-w-0 space-y-2 xl:sticky xl:top-6 self-start">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-medium">Preview</h2>
            <span className="text-xs text-slate-500">Exactly as it’s sent, with your name in place of each student’s</span>
          </div>
          <div className="rounded-xl border border-slate-700 overflow-hidden bg-white">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-slate-900">
              <p className="text-xs text-slate-500">Subject</p>
              <p className="font-semibold truncate">{preview?.subject || "(no subject yet)"}</p>
            </div>
            {previewError ? (
              <p className="p-6 text-sm text-red-600">{previewError}</p>
            ) : (
              <iframe
                title="Email preview"
                // Links open in a new tab instead of inside the preview.
                srcDoc={preview ? `<base target="_blank">${preview.html}` : ""}
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                className="w-full h-[70vh] bg-white"
              />
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmOpen}
        title={`Send to ${audienceSize?.toLocaleString() ?? "everyone in this audience"}?`}
        message={
          <>
            <p>
              “{draft.subject.trim()}” goes to {AUDIENCE_LABEL[draft.audience].toLowerCase()}
              {audienceSize !== undefined ? ` (${audienceSize.toLocaleString()})` : ""}.
            </p>
            <p className="mt-2">
              {limits?.dailyLimit
                ? `Up to ${limits.dailyLimit.toLocaleString()} go out a day, between 7am and 9pm${
                    days && days > 1 ? `, so this takes about ${days} days` : ""
                  }. `
                : ""}
              You can pause or stop it from its page, but emails already sent can’t be taken back.
            </p>
          </>
        }
        confirmLabel={busy === "send" ? "Starting…" : "Send"}
        loading={busy === "send"}
        onConfirm={handleSend}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
