"use client";

import { useCallback, useEffect, useState } from "react";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";
import { premiumDate as longDate } from "@/lib/premiumDate";

interface PackStatus {
  report: { finishedAt: string | null; built: string[]; unchanged: number; failed: { subject: string; reason: string }[] } | null;
  packs: { id: string; subject: string; version: number; questions: number; leftOut: number; size: number; createdAt: string }[];
}

const CHECK_EVERY_MS = 3000;

function sizeText(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The question packs school PCs download, and a button to make new ones now. */
export default function PacksPanel() {
  const [status, setStatus] = useState<PackStatus | null>(null);
  const [error, setError] = useState("");
  const building = Boolean(status?.report && !status.report.finishedAt);

  const load = useCallback(
    () =>
      apiClient<PackStatus>("/api/admin/packs")
        .then((data) => {
          setStatus(data);
          setError("");
        })
        .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn’t load the question packs.")),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // While packs are being made, keep the numbers fresh.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(() => void load(), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [building, load]);

  async function build() {
    try {
      await apiClient("/api/admin/packs/build", { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t start. Try again.");
    }
  }

  const report = status?.report;
  return (
    <section className="bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-lg">Question packs</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            School PCs download these. Subjects with new or edited questions are updated every night.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void build()}
          disabled={!status || building}
          className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:border-brand-500 disabled:opacity-50 transition-colors"
        >
          {building ? "Updating…" : "Update now"}
        </button>
      </div>

      {error && <p role="alert" className="text-sm text-red-500 dark:text-red-400">{error}</p>}
      {report?.finishedAt && (
        <p role="status" className="text-sm">
          Last update: {report.built.length} subject{report.built.length === 1 ? "" : "s"} updated, {report.unchanged} unchanged
          {report.failed.length > 0 && `. Failed, so still on the old pack: ${report.failed.map((f) => `${f.subject} (${f.reason})`).join(", ")}`}.
        </p>
      )}

      {!status ? (
        !error && <Loader className="py-8" />
      ) : status.packs.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No packs yet. Choose “Update now” to make them.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 dark:text-slate-400">
                <th scope="col" className="py-2 pr-4 font-medium">Subject</th>
                <th scope="col" className="py-2 pr-4 font-medium">Questions</th>
                <th scope="col" className="py-2 pr-4 font-medium">Size</th>
                <th scope="col" className="py-2 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {status.packs.map((p) => (
                <tr key={p.id} className="border-t border-slate-200 dark:border-slate-700">
                  <th scope="row" className="py-2 pr-4 text-left font-medium">{p.subject}</th>
                  <td className="py-2 pr-4">
                    {p.questions}
                    {p.leftOut > 0 && <span className="text-slate-500 dark:text-slate-400"> ({p.leftOut} left out: picture missing)</span>}
                  </td>
                  <td className="py-2 pr-4">{sizeText(p.size)}</td>
                  <td className="py-2">{longDate(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
