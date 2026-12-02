"use client";

import { useEffect, useState, useRef } from "react";
import MathText from "@/app/components/MathText";
import Loader from "@/app/components/Loader";
import { apiClient, ApiError } from "@/lib/api/client";
import { SCHOOLS } from "@/features/post-utme/constants";

interface ImportEntry {
  id: string;
  filename: string;
  format: string;
  status: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  publishedRows: number;
  /** Live counts from the question table (older API versions omit them). */
  createdQuestions?: number;
  publishedQuestions?: number;
  publishableQuestions?: number;
  unpublishedQuestions?: number;
  flaggedDrafts?: number;
  createdAt: string;
  uploadedBy: { name: string | null; email: string };
}

interface ParsedRow {
  subject: string;
  topic?: string;
  text: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: string;
  year?: string;
  difficulty?: string;
  explanation?: string;
  [key: string]: unknown;
}

type ImportMode = "STANDARD" | "POST_UTME";

const statusColors: Record<string, string> = {
  DONE: "bg-emerald-900/30 text-emerald-400",
  PROCESSING: "bg-amber-900/30 text-amber-400",
  PENDING: "bg-slate-700 text-slate-400",
  FAILED: "bg-red-900/30 text-red-400",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}

const CSV_TEMPLATE = `subject,topic,text,optionA,optionB,optionC,optionD,correctOption,year,difficulty,explanation
Mathematics,Algebra,"What is 2+2?","2","3","4","5","C",2024,EASY,"Basic addition: 2+2=4"`;

const POST_UTME_JSON_TEMPLATE = JSON.stringify(
  [
    {
      subject: "English Language",
      topic: "Comprehension",
      text: "Which of the following best defines the word 'ephemeral'?",
      optionA: "Lasting forever",
      optionB: "Short-lived",
      optionC: "Very large",
      optionD: "Extremely bright",
      correctOption: "B",
      year: 2023,
      difficulty: "MEDIUM",
      explanation: "Ephemeral means lasting for a very short time.",
    },
  ],
  null,
  2
);

function parseFile(file: File, text: string): ParsedRow[] {
  if (file.name.endsWith(".json")) {
    return JSON.parse(text) as ParsedRow[];
  }
  const lines = text.trim().split("\n");
  const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  return lines.slice(1).map((line) => {
    const values: string[] = [];
    let current = "";
    let inQuotes = false;
    for (const ch of line) {
      if (ch === '"') { inQuotes = !inQuotes; }
      else if (ch === "," && !inQuotes) { values.push(current); current = ""; }
      else { current += ch; }
    }
    values.push(current);
    return Object.fromEntries(headers.map((h, i) => [h, values[i]?.trim() ?? ""])) as ParsedRow;
  });
}

const OPTION_LABELS = ["A", "B", "C", "D"];
const OPTION_KEYS = ["optionA", "optionB", "optionC", "optionD"] as const;

function PreviewModal({
  rows,
  filename,
  mode,
  school,
  onConfirm,
  onCancel,
  uploading,
}: {
  rows: ParsedRow[];
  filename: string;
  mode: ImportMode;
  school: string;
  onConfirm: () => void;
  onCancel: () => void;
  uploading: boolean;
}) {
  const [page, setPage] = useState(0);
  const perPage = 10;
  const totalPages = Math.ceil(rows.length / perPage);
  const visible = rows.slice(page * perPage, (page + 1) * perPage);
  const schoolLabel = SCHOOLS.find((s) => s.id === school)?.name ?? school;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-slate-700 flex-shrink-0">
          <div>
            <h2 className="text-lg font-bold text-white">Preview Upload</h2>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <p className="text-xs text-slate-400">
                {rows.length} questions from <span className="font-mono text-slate-300">{filename}</span>
              </p>
              {mode === "POST_UTME" && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-900/30 text-amber-400 font-medium">
                  Post-UTME · {schoolLabel}
                </span>
              )}
            </div>
          </div>
          <button onClick={onCancel} className="p-2 rounded-full hover:bg-slate-800 text-slate-400 transition-colors">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {visible.map((row, i) => {
            const globalIdx = page * perPage + i;
            const correct = (row.correctOption ?? "").toUpperCase();
            return (
              <div key={globalIdx} className="bg-slate-800/60 border border-slate-700 rounded-xl p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="flex-shrink-0 text-xs font-bold text-brand-400 bg-brand-900/30 rounded-full px-2.5 py-1 mt-0.5">
                    Q{globalIdx + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-100 leading-relaxed">
                      <MathText text={row.text || "(no question text)"} />
                    </p>
                    <div className="flex gap-2 mt-1.5 flex-wrap">
                      {row.subject && <span className="text-xs bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full">{row.subject}</span>}
                      {row.topic && <span className="text-xs bg-slate-700 text-slate-400 px-2 py-0.5 rounded-full">{row.topic}</span>}
                      {row.year && <span className="text-xs bg-slate-700 text-slate-400 px-2 py-0.5 rounded-full">{row.year}</span>}
                      {row.difficulty && <span className="text-xs bg-slate-700 text-slate-400 px-2 py-0.5 rounded-full">{row.difficulty}</span>}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {OPTION_KEYS.map((key, idx) => {
                    const label = OPTION_LABELS[idx];
                    const isCorrect = correct === label;
                    return (
                      <div key={key}
                        className={`flex items-start gap-2.5 px-3 py-2 rounded-lg text-sm ${
                          isCorrect
                            ? "bg-emerald-900/30 border border-emerald-700/50 text-emerald-300"
                            : "bg-slate-900/40 border border-slate-700/40 text-slate-400"
                        }`}>
                        <span className={`flex-shrink-0 font-bold text-xs mt-0.5 ${isCorrect ? "text-emerald-400" : "text-slate-500"}`}>{label}</span>
                        <span className="leading-snug"><MathText text={String(row[key] ?? "")} /></span>
                      </div>
                    );
                  })}
                </div>

                {row.explanation && (
                  <p className="text-xs text-slate-500 italic border-l-2 border-slate-700 pl-3">
                    <MathText text={String(row.explanation)} />
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between p-5 border-t border-slate-700 flex-shrink-0 gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <button onClick={() => setPage((p) => p - 1)} disabled={page === 0}
              className="px-3 py-1.5 rounded-lg text-sm border border-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-800 transition-colors">
              Previous
            </button>
            <span className="text-xs text-slate-500">{page + 1} / {totalPages} pages · {rows.length} total</span>
            <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages - 1}
              className="px-3 py-1.5 rounded-lg text-sm border border-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-800 transition-colors">
              Next
            </button>
          </div>
          <div className="flex gap-3">
            <button onClick={onCancel} disabled={uploading}
              className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-800 text-sm font-medium transition-colors disabled:opacity-50">
              Cancel
            </button>
            <button onClick={onConfirm} disabled={uploading}
              className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 active:scale-95">
              {uploading ? (
                <>
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                  Uploading…
                </>
              ) : <>Confirm & Upload {rows.length} Questions</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ImportsPage() {
  const [imports, setImports] = useState<ImportEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [loadError, setLoadError] = useState("");
  const limit = 20;

  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishResult, setPublishResult] = useState<{ id: string; success: boolean; message: string } | null>(null);

  // Import mode
  const [mode, setMode] = useState<ImportMode>("STANDARD");
  const [selectedSchool, setSelectedSchool] = useState("");
  const [createMissingTopics, setCreateMissingTopics] = useState(true);

  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<{ success: boolean; message: string; details?: string } | null>(null);
  const [previewRows, setPreviewRows] = useState<ParsedRow[] | null>(null);
  const [previewFilename, setPreviewFilename] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [fileLabel, setFileLabel] = useState("Click to choose CSV or JSON file");

  async function handlePublish(imp: ImportEntry) {
    setPublishingId(imp.id);
    setPublishResult(null);
    try {
      const data = await apiClient<{ published: number }>(`/api/admin/imports/${imp.id}/publish`, { method: "POST" });
      setPublishResult({ id: imp.id, success: true, message: `${data.published} questions published.` });
      loadImports(page);
    } catch (e) {
      setPublishResult({ id: imp.id, success: false, message: (e as Error).message });
    } finally {
      setPublishingId(null);
    }
  }

  function loadImports(p = 0) {
    setLoading(true);
    apiClient<{ imports: ImportEntry[]; total: number }>(`/api/admin/imports?limit=${limit}&offset=${p * limit}`)
      .then((data) => { setImports(data.imports ?? []); setTotal(data.total ?? 0); })
      .catch(() => setLoadError("Failed to load import history. Please refresh."))
      .finally(() => setLoading(false));
  }

  useEffect(() => { loadImports(page); }, [page]);

  const totalPages = Math.ceil(total / limit);

  async function handleFileChange() {
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setFileLabel(file.name);
    setUploadResult(null);
    setParseError(null);

    try {
      const text = await file.text();
      const rows = parseFile(file, text);
      if (!Array.isArray(rows) || rows.length === 0) {
        setParseError("File parsed to an empty list. Check the format.");
        return;
      }
      setPreviewRows(rows);
      setPreviewFilename(file.name);
    } catch (e) {
      setParseError(`Failed to parse file: ${(e as Error).message}`);
    }
  }

  async function handleConfirmUpload() {
    const file = fileRef.current?.files?.[0];
    if (!file || !previewRows) return;

    if (mode === "POST_UTME" && !selectedSchool) {
      setParseError("Please select a school before uploading.");
      setPreviewRows(null);
      return;
    }

    setUploading(true);
    try {
      const body: Record<string, unknown> = {
        filename: file.name,
        rows: previewRows,
        examType: mode === "POST_UTME" ? "POST_UTME" : "JAMB",
        ...(mode === "POST_UTME" && { school: selectedSchool }),
        createMissingTopics,
      };

      const data = await apiClient<{
        created: number;
        totalRows: number;
        duplicates?: number;
        topicsCreated?: number;
        errors?: { row: number; errors: string[] }[];
      }>("/api/admin/imports", {
        method: "POST",
        body: JSON.stringify(body),
        // Embedded images are uploaded during the import, so allow well past the default.
        timeout: 300_000,
      });

      setPreviewRows(null);
      const notes = [
        data.duplicates ? `${data.duplicates} duplicates skipped (already in the bank or repeated in the file).` : "",
        data.topicsCreated ? `${data.topicsCreated} new topics created.` : "",
        data.errors?.length
          ? `${data.errors.length} rows had errors and were skipped (first: row ${data.errors[0].row}: ${data.errors[0].errors.join("; ")}).`
          : "",
      ].filter(Boolean);
      // A file whose every row failed (a missing subject, say) created nothing: don't report that as a success.
      const nothingSaved = data.created === 0 && Boolean(data.errors?.length);
      setUploadResult({
        success: !nothingSaved,
        message: nothingSaved
          ? `❌ Nothing imported from ${data.totalRows} rows.`
          : `✅ Import complete: ${data.created} questions created from ${data.totalRows} rows.`,
        details: notes.length ? notes.join(" ") : undefined,
      });
      if (fileRef.current) fileRef.current.value = "";
      setFileLabel("Click to choose CSV or JSON file");
      loadImports(0);
      setPage(0);
    } catch (e) {
      setPreviewRows(null);
      const msg = e instanceof ApiError ? e.message : (e as Error).message;
      setUploadResult({ success: false, message: `❌ ${msg}` });
    } finally {
      setUploading(false);
    }
  }

  function downloadTemplate() {
    if (mode === "POST_UTME") {
      const blob = new Blob([POST_UTME_JSON_TEMPLATE], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "post_utme_questions_template.json";
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const blob = new Blob([CSV_TEMPLATE], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "acadmate_questions_template.csv";
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  function handleModeChange(next: ImportMode) {
    setMode(next);
    setSelectedSchool("");
    setUploadResult(null);
    setParseError(null);
    setPreviewRows(null);
    setFileLabel("Click to choose CSV or JSON file");
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="space-y-8">
      {previewRows && (
        <PreviewModal
          rows={previewRows}
          filename={previewFilename}
          mode={mode}
          school={selectedSchool}
          onConfirm={handleConfirmUpload}
          onCancel={() => setPreviewRows(null)}
          uploading={uploading}
        />
      )}

      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-2">Imports</h1>
        <p className="text-slate-400">Upload question banks via CSV or JSON.</p>
      </div>

      {/* Upload Section */}
      <div className="bg-slate-800/50 border border-slate-700 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Upload Questions</h2>
          <button onClick={downloadTemplate}
            className="text-xs text-brand-400 hover:text-brand-300 font-semibold flex items-center gap-1 transition-colors">
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
            Download Template
          </button>
        </div>

        {/* Mode tabs */}
        <div className="flex gap-1 p-1 bg-slate-900/60 border border-slate-700 rounded-xl w-fit">
          <button
            onClick={() => handleModeChange("STANDARD")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${mode === "STANDARD" ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            JAMB / Standard
          </button>
          <button
            onClick={() => handleModeChange("POST_UTME")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${mode === "POST_UTME" ? "bg-amber-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            Post-UTME
          </button>
        </div>

        {/* Mode-specific instructions */}
        {mode === "STANDARD" ? (
          <div className="text-xs text-slate-400 space-y-1">
            <p>Required columns: <code className="bg-slate-700 px-1 rounded">subject, text, optionA, optionB, optionC, optionD, correctOption</code></p>
            <p>Optional: <code className="bg-slate-700 px-1 rounded">topic, year, difficulty (EASY/MEDIUM/HARD), explanation, imageUrl, examType, school, sourceType (IMPORTED/AI_ASSISTED), sourceRef</code></p>
            <p>Questions already in the bank are skipped automatically, so re-uploading a file is safe.</p>
            <p><code className="bg-slate-700 px-1 rounded">subject</code> can be the subject&apos;s name or its code (e.g. ENG). <code className="bg-slate-700 px-1 rounded">imageUrl</code> takes a link or an embedded <code className="bg-slate-700 px-1 rounded">data:image/…;base64</code> picture, which is uploaded on import.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-xs text-slate-400 space-y-1">
              <p>JSON format — same fields as JAMB. <code className="bg-slate-700 px-1 rounded">school</code> and <code className="bg-slate-700 px-1 rounded">examType</code> are set automatically from your selection below.</p>
              <p>Required fields: <code className="bg-slate-700 px-1 rounded">subject, text, optionA–D, correctOption</code></p>
              <p>Optional: <code className="bg-slate-700 px-1 rounded">topic, year, difficulty, explanation, imageUrl</code></p>
            </div>
            <div className="max-w-xs">
              <label className="block text-xs font-medium text-slate-400 mb-1.5">School *</label>
              <select
                value={selectedSchool}
                onChange={(e) => setSelectedSchool(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/50"
              >
                <option value="">Select school…</option>
                {SCHOOLS.map((s) => (
                  <option key={s.id} value={s.id}>{s.abbr} — {s.name}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        <label className="flex items-center gap-2 text-sm text-slate-300 select-none">
          <input
            type="checkbox"
            checked={createMissingTopics}
            onChange={(e) => setCreateMissingTopics(e.target.checked)}
            className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-brand-500"
          />
          Create topics that don&apos;t exist yet
          <span className="text-xs text-slate-500">(otherwise the question imports without a topic)</span>
        </label>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <label className="flex-1 flex items-center gap-3 px-4 py-3 border-2 border-dashed border-slate-600 hover:border-brand-500 rounded-xl cursor-pointer transition-colors min-h-[52px]">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400 flex-shrink-0"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
            <span className="text-sm text-slate-400 truncate">{fileLabel}</span>
            <input
              ref={fileRef}
              type="file"
              accept={mode === "POST_UTME" ? ".json" : ".csv,.json"}
              className="sr-only"
              onChange={handleFileChange}
            />
          </label>
          <button
            onClick={() => {
              if (mode === "POST_UTME" && !selectedSchool) {
                setParseError("Please select a school first.");
                return;
              }
              setParseError(null);
              fileRef.current?.click();
            }}
            className={`px-5 py-3 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 active:scale-95 text-white ${
              mode === "POST_UTME" ? "bg-amber-600 hover:bg-amber-500" : "bg-brand-600 hover:bg-brand-500"
            }`}
          >
            Preview & Upload
          </button>
        </div>

        {parseError && (
          <div className="px-4 py-3 rounded-xl text-sm bg-red-900/30 border border-red-700 text-red-400">
            {parseError}
          </div>
        )}

        {uploadResult && (
          <div className={`px-4 py-3 rounded-xl text-sm ${uploadResult.success ? "bg-emerald-900/30 border border-emerald-700 text-emerald-400" : "bg-red-900/30 border border-red-700 text-red-400"}`}>
            <p>{uploadResult.message}</p>
            {uploadResult.details && <p className="mt-1 text-xs opacity-80">{uploadResult.details}</p>}
          </div>
        )}
      </div>

      {/* History Table */}
      <div className="bg-slate-800/50 border border-slate-700 rounded-2xl p-6">
        <h2 className="text-lg font-bold text-white mb-4">Import History</h2>
        {loadError && <p className="text-red-500 text-sm mb-4">{loadError}</p>}
        {loading ? (
          <Loader className="py-8" />
        ) : imports.length === 0 ? (
          <p className="text-slate-400 text-sm py-8 text-center">No imports yet.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-700 text-slate-400">
                    <th className="pb-3 font-medium">File</th>
                    <th className="pb-3 font-medium">Date</th>
                    <th className="pb-3 font-medium">Rows</th>
                    <th className="pb-3 font-medium">Valid</th>
                    <th className="pb-3 font-medium">Errors</th>
                    <th className="pb-3 font-medium">Published</th>
                    <th className="pb-3 font-medium text-right">Status / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {imports.map((imp, i) => {
                    // Compare against what this import's Publish covers. Duplicates and skipped rows never become
                    // questions; flagged and unpublished ones are published one by one from Questions.
                    const published = imp.publishedQuestions ?? imp.publishedRows;
                    const publishable = imp.publishableQuestions ?? imp.validRows;
                    const flagged = imp.flaggedDrafts ?? 0;
                    const unpublished = imp.unpublishedQuestions ?? 0;
                    const isFullyPublished = publishable > 0 && published >= publishable;
                    const isPublishing = publishingId === imp.id;
                    const canPublish = imp.status === "DONE" && publishable > published;
                    const thisResult = publishResult?.id === imp.id ? publishResult : null;
                    return (
                      <tr key={imp.id}
                        className={`${i < imports.length - 1 ? "border-b border-slate-800" : ""} hover:bg-slate-800/50 transition-colors`}>
                        <td className="py-3">
                          <p className="font-medium text-white">{imp.filename}</p>
                          <p className="text-xs text-slate-500">{imp.uploadedBy.name ?? imp.uploadedBy.email}</p>
                          {thisResult && (
                            <p className={`text-xs mt-0.5 ${thisResult.success ? "text-emerald-400" : "text-red-400"}`}>
                              {thisResult.message}
                            </p>
                          )}
                        </td>
                        <td className="py-3 text-slate-400">{formatDate(imp.createdAt)}</td>
                        <td className="py-3 text-slate-300">{imp.totalRows}</td>
                        <td className="py-3 text-emerald-400">{imp.validRows}</td>
                        <td className="py-3 text-red-400">{imp.invalidRows}</td>
                        <td className="py-3 text-slate-300">
                          {published > 0 ? (
                            <span className={isFullyPublished ? "text-emerald-400" : "text-amber-400"}>
                              {published}/{publishable}
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                          {unpublished > 0 && (
                            <span className="block text-xs text-slate-400" title="Publish these from the Questions page">
                              {unpublished} unpublished
                            </span>
                          )}
                          {flagged > 0 && (
                            <span className="block text-xs text-amber-400" title="Fix these in the Question Builder and publish them individually">
                              {flagged} flagged
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${statusColors[imp.status] ?? "bg-slate-700 text-slate-400"}`}>
                              {imp.status}
                            </span>
                            {canPublish && (
                              <button onClick={() => handlePublish(imp)} disabled={isPublishing}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-brand-600 hover:bg-brand-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                                {isPublishing ? (
                                  <>
                                    <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                                    Publishing…
                                  </>
                                ) : "Publish"}
                              </button>
                            )}
                            {isFullyPublished && (
                              <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                                <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                                Live
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-6 pt-4 border-t border-slate-700">
                <p className="text-sm text-slate-400">
                  {page * limit + 1}–{Math.min((page + 1) * limit, total)} of {total}
                </p>
                <div className="flex gap-2">
                  <button onClick={() => setPage((p) => p - 1)} disabled={page === 0}
                    className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-800 transition-colors">
                    Previous
                  </button>
                  <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages - 1}
                    className="px-3 py-1.5 rounded-lg text-sm font-medium border border-slate-700 text-slate-300 disabled:opacity-40 hover:bg-slate-800 transition-colors">
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
