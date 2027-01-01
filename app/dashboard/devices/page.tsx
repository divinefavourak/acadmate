"use client";

import { useCallback, useEffect, useState } from "react";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";
import { premiumDate as longDate } from "@/lib/premiumDate";

interface Device {
  id: string;
  name: string;
  platform: string;
  linkedAt: string;
  lastSeenAt: string;
}
interface DeviceList {
  devices: Device[];
  max: number;
}

const PLATFORM: Record<string, string> = { windows: "Windows PC", android: "Android phone" };
const platformName = (p: string) => PLATFORM[p] ?? p;
const messageOf = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

export default function DevicesPage() {
  const [list, setList] = useState<DeviceList | null>(null);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(
    () =>
      apiClient<DeviceList>("/api/users/me/devices")
        .then((data) => {
          setList(data);
          setLoadError("");
        })
        .catch((err) => setLoadError(messageOf(err, "Couldn’t load your devices."))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) {
    return (
      <div role="alert" className="max-w-2xl glass-panel rounded-2xl p-6 space-y-3">
        <p className="font-semibold">{loadError}</p>
        <button type="button" onClick={() => void load()} className="btn-secondary px-4 py-2 text-sm">Try again</button>
      </div>
    );
  }
  if (!list) return <Loader className="py-20" />;

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-2">Your devices</h1>
        <p className="text-slate-500 dark:text-slate-400">
          Link the Acadmate app on your phone or PC to practise offline. You can link {list.max} at a time.
        </p>
      </div>
      <LinkForm full={list.devices.length >= list.max} onLinked={setList} />
      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-semibold">Linked</h2>
        {list.devices.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No devices yet.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {list.devices.map((d) => <DeviceRow key={d.id} device={d} onRemoved={setList} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Two steps: check what the code belongs to, then link it. */
function LinkForm({ full, onLinked }: { full: boolean; onLinked: (next: DeviceList) => void }) {
  const [code, setCode] = useState("");
  const [found, setFound] = useState<{ deviceName: string; platform: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linked, setLinked] = useState("");

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    setLinked("");
    try {
      await task();
    } catch (err) {
      setError(messageOf(err, "That didn’t work. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const body = JSON.stringify({ code });
  const check = () => run(async () => setFound(await apiClient("/api/users/me/devices/check-code", { method: "POST", body })));
  const link = () =>
    run(async () => {
      onLinked(await apiClient<DeviceList>("/api/users/me/devices", { method: "POST", body }));
      setLinked(`${found?.deviceName} is linked. Go back to the app to carry on.`);
      setFound(null);
      setCode("");
    });

  if (full) {
    return (
      <section className="glass-panel rounded-2xl p-6">
        <h2 className="text-lg font-semibold">Link a device</h2>
        {linked && <p role="status" className="mt-2 text-sm text-emerald-600 dark:text-emerald-400">{linked}</p>}
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">To link another device, remove one below first.</p>
      </section>
    );
  }

  return (
    <section className="glass-panel rounded-2xl p-6 space-y-4">
      <h2 className="text-lg font-semibold">Link a device</h2>
      {found ? (
        <div className="space-y-4">
          <p>
            Link <strong>{found.deviceName}</strong> ({platformName(found.platform)}) to your account? Only do this if it’s your own device
            and the code is showing on it now.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={() => void link()} className="btn-primary px-5 py-2.5 disabled:opacity-50">
              {busy ? "Linking…" : "Link this device"}
            </button>
            <button type="button" disabled={busy} onClick={() => setFound(null)} className="btn-secondary px-5 py-2.5">Cancel</button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void check();
          }}
        >
          <label htmlFor="link-code" className="block text-sm font-medium">Code shown in the app</label>
          <div className="flex flex-wrap gap-3">
            <input
              id="link-code"
              required
              maxLength={12}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              disabled={busy}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX"
              className="w-48 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 font-mono text-lg tracking-widest focus:outline-none focus:border-brand-500"
            />
            <button type="submit" disabled={busy || !code.trim()} className="btn-primary px-5 py-2.5 disabled:opacity-50">
              {busy ? "Checking…" : "Continue"}
            </button>
          </div>
        </form>
      )}
      {linked && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">{linked}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}

function DeviceRow({ device: d, onRemoved }: { device: Device; onRemoved: (next: DeviceList) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true);
    setError("");
    try {
      onRemoved(await apiClient<DeviceList>(`/api/users/me/devices/${d.id}`, { method: "DELETE" }));
    } catch (err) {
      setError(messageOf(err, "Couldn’t remove it. Try again."));
      setBusy(false);
    }
  }

  const small = "rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold hover:border-brand-500 disabled:opacity-50";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div>
        <p className="font-semibold">{d.name}</p>
        <p className="text-sm text-slate-500 dark:text-slate-400">{platformName(d.platform)}, last online {longDate(d.lastSeenAt)}</p>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
      {asking ? (
        <div className="flex items-center gap-2 text-sm">
          <span>Remove it?</span>
          <button type="button" disabled={busy} onClick={() => void remove()} className={`${small} text-red-600 dark:text-red-400`}>{busy ? "Removing…" : "Yes, remove"}</button>
          <button type="button" disabled={busy} onClick={() => setAsking(false)} className={small}>No</button>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking(true)} aria-label={`Remove ${d.name}`} className={small}>Remove</button>
      )}
    </li>
  );
}
