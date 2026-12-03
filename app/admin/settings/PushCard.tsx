"use client";

import { useEffect, useState } from "react";
import Loader from "@/app/components/Loader";
import ConfirmModal from "@/app/components/ConfirmModal";
import { apiClient, ApiError } from "@/lib/api/client";
import { enablePush, getPushState, type PushState } from "@/lib/push";

interface PushSettings {
  enabled: boolean;
  streakReminders: boolean;
  ready?: boolean;
  devices?: number;
  students?: number;
  myDevices?: number;
}

type RunResult = { devices: number; sent: number; failed: number; removed: number };
type PostOption = { id: string; slug: string; title: string; publishedAt: string | null };

const TITLE_MAX = 60;
const BODY_MAX = 180;

/** Fits text into a push field, ending with … when it had to be cut. */
function clip(text: string, max: number) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function Switch({ on, label, disabled, onClick }: { on: boolean; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative shrink-0 mt-1 h-7 w-12 rounded-full transition-colors disabled:opacity-60 ${
        on ? "bg-brand-600" : "bg-slate-300 dark:bg-slate-700"
      }`}
    >
      <span
        className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
          on ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

const inputClass =
  "w-full px-3 py-2 rounded-lg bg-white/60 dark:bg-black/30 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/50";

/**
 * Push notifications: master switch, the 19:00 streak saver, a test to your
 * own devices, and a broadcast to everyone who turned push on (see
 * acadmate-api PushService).
 */
export default function PushCard() {
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [here, setHere] = useState<PushState | null>(null);
  const [busy, setBusy] = useState<"enabled" | "streak" | "device" | "test" | "broadcast" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [draft, setDraft] = useState({ title: "", body: "", url: "/dashboard" });
  const [confirming, setConfirming] = useState(false);
  const [posts, setPosts] = useState<PostOption[]>([]);
  const [postId, setPostId] = useState("");

  function load() {
    return apiClient<PushSettings>("/api/admin/settings/push")
      .then(setSettings)
      .catch(() => setMessage({ tone: "error", text: "Couldn’t load push settings." }));
  }

  useEffect(() => {
    load();
    getPushState().then(setHere).catch(() => setHere("unsupported"));
    // Published posts only: a broadcast to a draft would open a 404.
    apiClient<{ posts: PostOption[] }>("/api/admin/blog?limit=50")
      .then((r) => setPosts(r.posts.filter((p) => p.publishedAt)))
      .catch(() => setPosts([]));
  }, []);

  /** Fills the broadcast from a blog post: its title, excerpt and link. Still editable after. */
  async function pickPost(id: string) {
    setPostId(id);
    if (!id) return;
    const post = posts.find((p) => p.id === id);
    if (!post) return;
    setDraft({ title: clip(post.title, TITLE_MAX), body: "", url: `/blog/${post.slug}` });
    try {
      const full = await apiClient<{ excerpt?: string | null }>(`/api/admin/blog/${id}`);
      setDraft((d) => (d.url === `/blog/${post.slug}` && !d.body ? { ...d, body: clip(full.excerpt ?? "", BODY_MAX) } : d));
    } catch {
      // keep the title and link; the message can be typed
    }
  }

  const fail = (err: unknown, fallback: string) =>
    setMessage({ tone: "error", text: err instanceof ApiError ? err.message : fallback });

  async function save(patch: Partial<PushSettings>, kind: "enabled" | "streak") {
    if (!settings || busy) return;
    setBusy(kind);
    setMessage(null);
    try {
      const updated = await apiClient<PushSettings>("/api/admin/settings/push", { method: "PATCH", body: JSON.stringify(patch) });
      setSettings({ ...settings, ...updated });
    } catch (err) {
      fail(err, "Couldn’t save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function turnOnHere() {
    setBusy("device");
    setMessage(null);
    try {
      setHere(await enablePush());
      await load();
    } catch {
      setMessage({ tone: "error", text: "Couldn’t turn on push in this browser." });
    } finally {
      setBusy(null);
    }
  }

  async function sendTest() {
    setBusy("test");
    setMessage(null);
    try {
      const r = await apiClient<RunResult>("/api/admin/settings/push/test", { method: "POST" });
      setMessage(
        r.devices === 0
          ? { tone: "error", text: "You haven’t turned push on in any browser yet." }
          : { tone: r.sent ? "ok" : "error", text: `Sent to ${r.sent} of your ${r.devices} device${r.devices === 1 ? "" : "s"}.` },
      );
      if (r.removed) await load();
    } catch (err) {
      fail(err, "Couldn’t send the test.");
    } finally {
      setBusy(null);
    }
  }

  async function broadcast() {
    setBusy("broadcast");
    setMessage(null);
    try {
      const r = await apiClient<{ started: boolean; devices: number; reason?: string }>("/api/admin/settings/push/broadcast", {
        method: "POST",
        // Trimmed the way draftValid checks it; the API validates what it gets.
        body: JSON.stringify({ title: draft.title.trim(), body: draft.body.trim(), url: draft.url.trim() }),
      });
      if (r.started) {
        setMessage({ tone: "ok", text: `Sending to ${r.devices} device${r.devices === 1 ? "" : "s"}. It takes a minute or so.` });
        setDraft({ title: "", body: "", url: "/dashboard" });
        setPostId("");
      } else {
        setMessage({ tone: "error", text: r.reason ?? "Nothing was sent." });
      }
    } catch (err) {
      fail(err, "Couldn’t send. Try again.");
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  const draftValid =
    draft.title.trim().length > 0 &&
    draft.title.length <= TITLE_MAX &&
    draft.body.trim().length > 0 &&
    draft.body.length <= BODY_MAX &&
    /^\/(?![/\\])/.test(draft.url.trim());

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight mb-2">Push notifications</h2>
        <p className="text-slate-500 dark:text-slate-400">
          Students turn these on from their dashboard or profile. At 19:00 (Lagos time), anyone with a streak of 2+
          days who hasn’t practised yet that day gets “your streak ends at midnight”. Students you grant Premium get a
          notice. Broadcasts go to everyone who turned push on.
        </p>
      </div>

      {!settings ? (
        message ? null : <Loader className="py-4" />
      ) : (
        <div className="glass-panel p-5 rounded-2xl space-y-5">
          {settings.ready === false && (
            <p className="px-3 py-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 text-sm">
              Push isn’t configured on the server (VAPID keys are missing), so nothing will send and students won’t see
              the option.
            </p>
          )}

          <p className="text-sm">
            <strong>{settings.students ?? 0}</strong> student{settings.students === 1 ? "" : "s"} on{" "}
            <strong>{settings.devices ?? 0}</strong> device{settings.devices === 1 ? "" : "s"} have push on.
          </p>

          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-lg">Push notifications</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {settings.enabled ? "On." : "Off. Nothing is sent, broadcasts included."}
              </p>
            </div>
            <Switch on={settings.enabled} label="Push notifications" disabled={busy !== null} onClick={() => save({ enabled: !settings.enabled }, "enabled")} />
          </div>

          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-lg">Streak saver</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {settings.streakReminders ? "On. The next one goes out at 19:00." : "Off."}
              </p>
            </div>
            <Switch
              on={settings.streakReminders}
              label="Streak saver"
              disabled={busy !== null || !settings.enabled}
              onClick={() => save({ streakReminders: !settings.streakReminders }, "streak")}
            />
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
            {here === "off" && (
              <button
                type="button"
                onClick={turnOnHere}
                disabled={busy !== null || settings.ready === false}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:border-brand-500 disabled:opacity-50"
              >
                {busy === "device" ? "Turning on…" : "Turn on push in this browser"}
              </button>
            )}
            <button
              type="button"
              onClick={sendTest}
              disabled={busy !== null || settings.ready === false}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:border-brand-500 disabled:opacity-50"
            >
              {busy === "test" ? "Sending…" : "Send me a test"}
            </button>
            <p className="w-full text-xs text-slate-500">
              Goes to the browsers where you turned push on ({settings.myDevices ?? 0} now).
              {here === "denied" && " Notifications are blocked for this site in this browser."}
            </p>
          </div>

          <form
            className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (draftValid) setConfirming(true);
            }}
          >
            <h3 className="font-semibold text-lg">Send to everyone</h3>
            {posts.length > 0 && (
              <label className="block">
                <span className="block text-sm font-medium mb-1">Start from a blog post (optional)</span>
                <select value={postId} onChange={(e) => pickPost(e.target.value)} className={`${inputClass} max-w-md`}>
                  <option value="">None, I’ll write it</option>
                  {posts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <span className="block mt-1 text-xs text-slate-500">
                  Fills in the post’s title, a line from its excerpt and its link. Edit them before you send.
                </span>
              </label>
            )}
            <label className="block">
              <span className="block text-sm font-medium mb-1">Title</span>
              <input
                value={draft.title}
                maxLength={TITLE_MAX}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Government questions are live"
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className="block text-sm font-medium mb-1">Message</span>
              <textarea
                value={draft.body}
                maxLength={BODY_MAX}
                rows={2}
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                placeholder="1,500 past questions with answers. Try today's challenge."
                className={inputClass}
              />
              <span className="block mt-1 text-xs text-slate-500">
                {draft.body.length}/{BODY_MAX}. Phones cut long messages short, so put the point first.
              </span>
            </label>
            <label className="block">
              <span className="block text-sm font-medium mb-1">Opens</span>
              <input
                value={draft.url}
                onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                placeholder="/past-questions"
                className={`${inputClass} max-w-sm`}
              />
              <span className="block mt-1 text-xs text-slate-500">A page on Acadmate, starting with /</span>
            </label>
            <button
              type="submit"
              disabled={busy !== null || !draftValid || !settings.enabled || settings.ready === false || !settings.devices}
              className="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold disabled:opacity-50"
            >
              Send to {settings.devices ?? 0} device{settings.devices === 1 ? "" : "s"}
            </button>
          </form>
        </div>
      )}

      {message && (
        <p
          role="status"
          className={`text-sm ${message.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}
        >
          {message.text}
        </p>
      )}

      <ConfirmModal
        open={confirming}
        title="Send this to everyone?"
        message={
          <>
            <strong>{draft.title}</strong>
            <br />
            {draft.body}
            <br />
            <span className="text-xs text-slate-500">
              Goes to {settings?.devices ?? 0} devices now and can’t be taken back.
            </span>
          </>
        }
        confirmLabel="Send"
        loading={busy === "broadcast"}
        onConfirm={broadcast}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
