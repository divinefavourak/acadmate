"use client";

import { useEffect, useState } from "react";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";

interface Prices {
  bands: { upTo: number; priceNaira: number }[];
}
interface Row {
  id: number;
  upTo: string;
  price: string;
}

const ENDPOINT = "/api/admin/settings/school-prices";
const MAX_ROWS = 10;
const numberOf = (text: string) => Number(text.replace(/[,\s₦]/g, ""));
const isWhole = (text: string) => text.trim() !== "" && Number.isInteger(numberOf(text)) && numberOf(text) > 0;

let nextId = 0;
const rowsOf = (p: Prices): Row[] =>
  p.bands.map((b) => ({ id: nextId++, upTo: String(b.upTo), price: String(b.priceNaira) }));

/** What schools pay each year, shown on the public /schools page. */
export default function SchoolPricesCard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    apiClient<Prices>(ENDPOINT)
      .then((p) => setRows(rowsOf(p)))
      .catch(() => setMessage({ ok: false, text: "Couldn’t load the school prices." }));
  }, []);

  function change(next: Row[]) {
    setRows(next);
    setDirty(true);
    setMessage(null);
  }
  const edit = (id: number, patch: Partial<Row>) => rows && change(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const valid = rows?.every((r) => isWhole(r.upTo) && isWhole(r.price)) ?? false;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!rows || !valid || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const bands = rows.map((r) => ({ upTo: numberOf(r.upTo), priceNaira: numberOf(r.price) }));
      setRows(rowsOf(await apiClient<Prices>(ENDPOINT, { method: "PUT", body: JSON.stringify({ bands }) })));
      setDirty(false);
      setMessage({ ok: true, text: "Saved. The schools page shows the new prices within an hour." });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : "Couldn’t save. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full px-3 py-2 rounded-lg bg-white/60 dark:bg-black/30 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/50";

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight mb-2">School prices</h2>
        <p className="text-slate-500 dark:text-slate-400">
          What a school pays for one year, by number of computers. With no prices here, the schools page says to ask on WhatsApp.
        </p>
      </div>
      {!rows ? (
        message ? <p role="alert" className="text-sm text-red-600 dark:text-red-400">{message.text}</p> : <Loader className="py-4" />
      ) : (
        <form onSubmit={save} className="glass-panel p-5 rounded-2xl space-y-4">
          <fieldset disabled={busy} className="space-y-3 disabled:opacity-70">
            {rows.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">No prices yet.</p>}
            {rows.map((r, i) => (
              <div key={r.id} className="flex items-end gap-3">
                <label className="flex-1">
                  <span className="block text-sm font-medium mb-1">Up to (computers)</span>
                  <input inputMode="numeric" value={r.upTo} onChange={(e) => edit(r.id, { upTo: e.target.value })} className={input} />
                </label>
                <label className="flex-1">
                  <span className="block text-sm font-medium mb-1">Price for one year (₦)</span>
                  <input inputMode="numeric" value={r.price} onChange={(e) => edit(r.id, { price: e.target.value })} className={input} />
                </label>
                <button type="button" aria-label={`Remove price ${i + 1}`} onClick={() => change(rows.filter((x) => x.id !== r.id))} className="px-3 py-2 text-sm font-semibold text-red-600 dark:text-red-400">
                  Remove
                </button>
              </div>
            ))}
            {rows.length < MAX_ROWS && (
              <button type="button" onClick={() => change([...rows, { id: nextId++, upTo: "", price: "" }])} className="text-sm font-semibold text-brand-600 dark:text-brand-400">
                Add a price
              </button>
            )}
          </fieldset>
          <div className="flex items-center gap-3 flex-wrap">
            <button type="submit" disabled={busy || !dirty || !valid} className="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold disabled:opacity-50">
              {busy ? "Saving…" : "Save"}
            </button>
            {dirty && !valid && <p className="text-sm text-slate-500 dark:text-slate-400">Fill every box with a whole number.</p>}
            {message && (
              <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                {message.text}
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
