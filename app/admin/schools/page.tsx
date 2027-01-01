"use client";

import { useCallback, useEffect, useState } from "react";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";
import { premiumDate as longDate } from "@/lib/premiumDate";
import PacksPanel from "./PacksPanel";

interface Licence {
  id: string;
  key: string;
  school: string;
  contactName: string | null;
  contactPhone: string | null;
  computers: number;
  startsAt: string;
  endsAt: string;
  revokedAt: string | null;
  note: string | null;
  activations: { id: string; machineName: string | null; appVersion: string | null; activatedAt: string; lastSeenAt: string }[];
}

type Action = "renew" | "revoke" | "restore" | "release";

const CONFIRM: Partial<Record<Action, { ask: string; yes: string }>> = {
  renew: { ask: "Add one year to this licence?", yes: "Yes, add a year" },
  revoke: { ask: "Cancel this licence? The school’s app finds out the next time it goes online.", yes: "Yes, revoke it" },
  release: { ask: "Free this licence from its main PC? The school can then activate another one.", yes: "Yes, move it" },
};

const FIELD =
  "w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-brand-500";
const CARD = "bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4";
const SMALL =
  "px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:border-brand-500 disabled:opacity-50 transition-colors";

const EMPTY = { school: "", computers: "", contactName: "", contactPhone: "", note: "" };
type Form = typeof EMPTY;

/** What the API expects. Empty optional fields are sent as "" on an edit, so they can be cleared. */
function toBody(form: Form, keepEmpty: boolean) {
  const text = (v: string) => (v.trim() || keepEmpty ? v.trim() : undefined);
  return JSON.stringify({
    school: form.school.trim(),
    computers: Number(form.computers),
    contactName: text(form.contactName),
    contactPhone: text(form.contactPhone),
    note: text(form.note),
  });
}

function messageOf(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

export default function SchoolsPage() {
  const [licences, setLicences] = useState<Licence[] | null>(null);
  const [ready, setReady] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(
    () =>
      apiClient<{ ready: boolean; licences: Licence[] }>("/api/admin/licences")
        .then((data) => {
          setLicences(data.licences);
          setReady(data.ready);
          setLoadError("");
        })
        .catch((err) => setLoadError(messageOf(err, "Couldn’t load the licences."))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const replace = (next: Licence) => setLicences((all) => all?.map((l) => (l.id === next.id ? next : l)) ?? null);

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const made = await apiClient<Licence>("/api/admin/licences", { method: "POST", body: toBody(form, false) });
      setLicences((all) => [made, ...(all ?? [])]);
      setForm(EMPTY);
      setMessage({ ok: true, text: `${made.school}’s key is ${made.key}. Send it to the school; they type it into the app on their main PC.` });
    } catch (err) {
      setMessage({ ok: false, text: messageOf(err, "Couldn’t create the licence. Try again.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-2">Schools</h1>
        <p className="text-slate-500 dark:text-slate-400">Yearly licences for the school app, and the questions it downloads.</p>
      </div>

      {!ready && (
        <p role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20 p-4 text-sm">
          The signing key isn’t set on the server, so schools can’t activate yet. Add LICENCE_PRIVATE_KEY to the API’s environment.
        </p>
      )}

      <form onSubmit={issue} className={CARD}>
        <h2 className="font-semibold text-lg">New school licence</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Create it after you’ve checked the school’s transfer. It lasts one year from today.
        </p>
        <LicenceFields form={form} onChange={setForm} />
        <button
          type="submit"
          disabled={busy}
          className="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors"
        >
          {busy ? "Creating…" : "Create licence"}
        </button>
        {message && (
          <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}`}>
            {message.text}
          </p>
        )}
      </form>

      <section className={CARD}>
        <h2 className="font-semibold text-lg">Licences</h2>
        {loadError ? (
          <p role="alert" className="text-sm text-red-500 dark:text-red-400">{loadError}</p>
        ) : !licences ? (
          <Loader className="py-8" />
        ) : licences.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No licences yet.</p>
        ) : (
          <ul className="space-y-3">
            {licences.map((l) => (
              <LicenceRow key={l.id} licence={l} onChange={replace} onStale={load} />
            ))}
          </ul>
        )}
      </section>

      <PacksPanel />
    </div>
  );
}

function LicenceFields({ form, onChange }: { form: Form; onChange: (next: Form) => void }) {
  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...form, [key]: e.target.value });
  const label = "block text-sm font-medium mb-1";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label>
        <span className={label}>School</span>
        <input required maxLength={150} value={form.school} onChange={set("school")} className={FIELD} />
      </label>
      <label>
        <span className={label}>Student computers</span>
        <input required type="number" min={1} max={2000} value={form.computers} onChange={set("computers")} placeholder="e.g. 40" className={FIELD} />
      </label>
      <label>
        <span className={label}>Contact name (optional)</span>
        <input maxLength={100} value={form.contactName} onChange={set("contactName")} className={FIELD} />
      </label>
      <label>
        <span className={label}>Contact phone (optional)</span>
        <input type="tel" maxLength={30} value={form.contactPhone} onChange={set("contactPhone")} className={FIELD} />
      </label>
      <label className="sm:col-span-2">
        <span className={label}>Note (optional)</span>
        <input maxLength={300} value={form.note} onChange={set("note")} placeholder="e.g. amount, bank and date of the transfer" className={FIELD} />
      </label>
    </div>
  );
}

function statusOf(l: Licence): { text: string; tone: string } {
  if (l.revokedAt) return { text: "Revoked", tone: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400" };
  if (new Date(l.endsAt) <= new Date()) return { text: "Ended", tone: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300" };
  if (l.activations.length === 0) return { text: "Not activated", tone: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400" };
  return { text: "Active", tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400" };
}

function LicenceRow({ licence: l, onChange, onStale }: { licence: Licence; onChange: (next: Licence) => void; onStale: () => void }) {
  const [asking, setAsking] = useState<Action | null>(null);
  const [editing, setEditing] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const status = statusOf(l);
  const pc = l.activations[0];

  async function send(path: string, method: "POST" | "PATCH", body?: string) {
    setBusy(true);
    setError("");
    try {
      onChange(await apiClient<Licence>(`/api/admin/licences/${l.id}${path}`, { method, body }));
      setAsking(null);
      setEditing(null);
    } catch (err) {
      setError(messageOf(err, "That didn’t work. Try again."));
      if (err instanceof ApiError && err.status === 409) onStale();
    } finally {
      setBusy(false);
    }
  }

  const run = (action: Action) =>
    send(`/${action}`, "POST", action === "renew" ? JSON.stringify({ endsAt: l.endsAt }) : undefined);

  function copy() {
    navigator.clipboard
      .writeText(l.key)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => setError("Couldn’t copy. Select the key and copy it."));
  }

  return (
    <li className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">
            {l.school} <span className={`ml-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${status.tone}`}>{status.text}</span>
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {l.computers} computer{l.computers === 1 ? "" : "s"} · {new Date(l.endsAt) <= new Date() ? "ended" : "until"} {longDate(l.endsAt)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {pc ? `Main PC: ${pc.machineName ?? "unnamed"}, last online ${longDate(pc.lastSeenAt)}` : "No main PC yet"}
          </p>
          {(l.contactName || l.contactPhone || l.note) && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{[l.contactName, l.contactPhone, l.note].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <code className="text-sm font-bold">{l.key}</code>
          <button type="button" onClick={copy} aria-label={`Copy the key for ${l.school}`} className={SMALL}>
            <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send("", "PATCH", toBody(editing, true));
          }}
        >
          <LicenceFields form={editing} onChange={setEditing} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={SMALL}>{busy ? "Saving…" : "Save"}</button>
            <button type="button" disabled={busy} onClick={() => setEditing(null)} className={SMALL}>Cancel</button>
          </div>
        </form>
      ) : asking ? (
        <div role="group" className="flex flex-wrap items-center gap-2 text-sm">
          <span>{CONFIRM[asking]?.ask}</span>
          <button type="button" disabled={busy} onClick={() => void run(asking)} className={SMALL}>{busy ? "Working…" : CONFIRM[asking]?.yes}</button>
          <button type="button" disabled={busy} onClick={() => setAsking(null)} className={SMALL}>No</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {l.revokedAt ? (
            <button type="button" disabled={busy} onClick={() => void run("restore")} className={SMALL}>Restore</button>
          ) : (
            <>
              <button type="button" onClick={() => setAsking("renew")} className={SMALL}>Renew</button>
              {pc && <button type="button" onClick={() => setAsking("release")} className={SMALL}>Move to another PC</button>}
              <button type="button" onClick={() => setAsking("revoke")} className={`${SMALL} text-red-600 dark:text-red-400`}>Revoke</button>
            </>
          )}
          <button
            type="button"
            onClick={() =>
              setEditing({
                school: l.school,
                computers: String(l.computers),
                contactName: l.contactName ?? "",
                contactPhone: l.contactPhone ?? "",
                note: l.note ?? "",
              })
            }
            className={SMALL}
          >
            Edit
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-500 dark:text-red-400">{error}</p>}
    </li>
  );
}
