"use client";

import { useEffect, useState, useRef, Suspense, Fragment } from "react";
import { useSearchParams } from "next/navigation";
import MathText from "@/app/components/MathText";
import MiniBarChart from "@/app/admin/components/MiniBarChart";
import Folder from "@/app/components/Folder";
import { apiClient } from "@/lib/api/client";
import { SCHOOLS } from "@/features/post-utme/constants";
import QuestionBuilder, { emptyForm, OPTION_LABELS, type QuestionForm } from "./QuestionBuilder";

type ExamCategory = "JAMB" | "POST_UTME";

interface QuestionEntry {
  id: string;
  text: string;
  difficulty: string;
  year: number | null;
  school: string | null;
  examType: string | null;
  isPublished: boolean;
  isFlagged: boolean;
  flagCount: number;
  aiAssisted: boolean;
  sourceType: string;
  subject: { id: string; name: string };
  topic: { id: string; name: string } | null;
  _count: { options: number };
}

interface OptionEntry {
  id: string;
  label: string;
  text: string;
  isCorrect: boolean;
}

interface FullQuestionEntry extends QuestionEntry {
  options: OptionEntry[];
  explanation: { id: string; text: string } | null;
  imageUrl: string | null;
}

interface SubjectOption {
  id: string;
  name: string;
  _count?: { questions: number };
}

const difficultyColors: Record<string, string> = {
  EASY: "text-emerald-400",
  MEDIUM: "text-amber-400",
  HARD: "text-red-400",
};

const SUBJECT_COLORS = [
  "#4F46E5", "#7C3AED", "#2563EB", "#0891B2",
  "#059669", "#65A30D", "#D97706", "#DC2626",
  "#DB2777", "#9333EA", "#0D9488", "#EA580C",
];

const SCHOOL_COLORS = [
  "#16A34A", "#2563EB", "#7C3AED", "#DC2626",
  "#D97706", "#0891B2",
];

/** Where a question lives, e.g. "JAMB · Chemistry · 1983", for search results that span folders. */
function questionPlace(q: QuestionEntry): string {
  const exam = q.examType === "POST_UTME"
    ? `Post-UTME${q.school ? ` ${SCHOOLS.find((s) => s.id === q.school)?.abbr ?? q.school}` : ""}`
    : q.examType ?? "No exam";
  return [exam, q.subject.name, q.year ?? "No year"].join(" · ");
}

function validateForm(f: QuestionForm): string | null {
  if (f.options.filter((o) => o.isCorrect).length !== 1) return "Select exactly one correct answer.";
  if (f.options.some((o) => !o.text.trim())) return "All four option texts are required.";
  return null;
}

/** The fields create and edit send the same way. */
function basePayload(f: QuestionForm): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    text: f.text.trim(),
    difficulty: f.difficulty,
    options: f.options.map((o, i) => ({ label: o.label, text: o.text.trim(), isCorrect: o.isCorrect, sortOrder: i })),
  };
  if (f.year) payload.year = Number(f.year);
  if (f.examType) payload.examType = f.examType;
  if (f.school) payload.school = f.school;
  if (f.explanation.trim()) payload.explanation = f.explanation.trim();
  return payload;
}

export default function QuestionsPageWrapper() {
  return (
    <Suspense>
      <QuestionsPage />
    </Suspense>
  );
}

function QuestionsPage() {
  const [questions, setQuestions] = useState<QuestionEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [publishedFilter, setPublishedFilter] = useState<string>("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const limit = 20;

  const [showForm, setShowForm] = useState(false);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  // Navigation state
  const [activeCategory, setActiveCategory] = useState<ExamCategory | null>(null);
  const [activeSubject, setActiveSubject] = useState<SubjectOption | null>(null);
  const [activeSchool, setActiveSchool] = useState<string | null>(null);
  const [activeYear, setActiveYear] = useState<number | "unknown" | null>(null);
  const [years, setYears] = useState<{ year: number | null; count: number }[]>([]);
  const [schools, setSchools] = useState<{ school: string; count: number }[]>([]);

  const [formError, setFormError] = useState("");

  const [previewQuestion, setPreviewQuestion] = useState<FullQuestionEntry | null>(null);
  const [loadingPreview, setLoadingPreview] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [editQuestion, setEditQuestion] = useState<FullQuestionEntry | null>(null);
  const [loadingEdit, setLoadingEdit] = useState<string | null>(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");

  // Inline quick-edit (just text + correct answer, no modal needed)
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [quickEditText, setQuickEditText] = useState("");
  const [quickEditCorrect, setQuickEditCorrect] = useState("");
  const [quickEditSaving, setQuickEditSaving] = useState(false);

  const [activeTab, setActiveTab] = useState<"questions" | "flagged" | "analytics">("questions");
  const [flaggedQuestions, setFlaggedQuestions] = useState<QuestionEntry[]>([]);
  const [loadingFlagged, setLoadingFlagged] = useState(false);
  const [analyticsData, setAnalyticsData] = useState<{ subject: string; questions: number; flagged: number }[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkPublishing, setBulkPublishing] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkUnflagging, setBulkUnflagging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const [bulkNotice, setBulkNotice] = useState("");
  const [fetchError, setFetchError] = useState<string | null>(null);

  const searchParams = useSearchParams();
  const highlightId = searchParams.get("highlight");
  const subjectIdParam = searchParams.get("subjectId");
  const highlightRef = useRef<HTMLDivElement | null>(null);


  useEffect(() => {
    if (highlightId) setActiveTab("flagged");
  }, [highlightId]);

  useEffect(() => {
    if (highlightId && activeTab === "flagged" && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightId, activeTab, flaggedQuestions]);

  async function handleImageUpload(
    file: File,
    setter: (url: string) => void,
    setUploading: (v: boolean) => void
  ) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const data = await apiClient<{ url: string }>("/api/upload", { method: "POST", body: fd });
      setter(data.url);
    } catch (err) {
      console.error("Image upload failed", err);
      setFormError("Image upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  // Load subjects + initial flagged count
  useEffect(() => {
    apiClient<{ subjects: SubjectOption[] }>("/api/admin/subjects")
      .then((data) => setSubjects(data.subjects ?? []))
      .catch((err) => console.error("Failed to load subjects", err));
    apiClient<{ questions: QuestionEntry[] }>("/api/admin/questions?flagged=true&limit=500")
      .then((data) => setFlaggedQuestions(data.questions ?? []))
      .catch((err) => console.error("Failed to load flagged questions", err));
  }, []);

  // Load schools when POST_UTME category is active
  useEffect(() => {
    if (activeCategory !== "POST_UTME") return;
    apiClient<{ schools: { school: string; count: number }[] }>("/api/admin/schools")
      .then((data) => setSchools(data.schools ?? []))
      .catch((err) => console.error("Failed to load schools", err));
  }, [activeCategory]);

  // Load years for JAMB subject
  useEffect(() => {
    if (activeCategory !== "JAMB" || !activeSubject) return;
    apiClient<{ years: { year: number | null; count: number }[] }>(
      `/api/admin/subjects/${activeSubject.id}/years?examType=JAMB`
    )
      .then((data) => setYears(data.years ?? []))
      .catch((err) => console.error("Failed to load years", err));
  }, [activeCategory, activeSubject]);

  // Load years for Post-UTME school
  useEffect(() => {
    if (activeCategory !== "POST_UTME" || !activeSchool) return;
    apiClient<{ years: { year: number | null; count: number }[] }>(
      `/api/admin/schools/${activeSchool}/years`
    )
      .then((data) => setYears(data.years ?? []))
      .catch((err) => console.error("Failed to load years", err));
  }, [activeCategory, activeSchool]);

  // Search once typing pauses, not on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Load questions
  useEffect(() => {
    setSelectedIds(new Set());
    setConfirmDelete(false);

    // Direct subject view (from ?subjectId= URL param)
    if (subjectIdParam) {
      setLoading(true);
      setFetchError(null);
      const params = new URLSearchParams({ limit: String(limit), offset: String(page * limit) });
      params.set("subjectId", subjectIdParam);
      if (publishedFilter !== "") params.set("isPublished", publishedFilter);
      if (search) params.set("search", search);
      apiClient<{ questions: QuestionEntry[]; total: number }>(`/api/admin/questions?${params}`)
        .then((data) => { setQuestions(data.questions ?? []); setTotal(data.total ?? 0); })
        .catch((err) => { console.error("Failed to load questions", err); setFetchError("Could not load questions. Please refresh."); })
        .finally(() => setLoading(false));
      return;
    }

    const hasContext =
      (activeCategory === "JAMB" && activeSubject && activeYear !== null) ||
      (activeCategory === "POST_UTME" && activeSchool && activeYear !== null);

    // A search runs in whatever is open (all questions, an exam, a subject, a year) without picking a year first.
    if (!hasContext && !search) {
      setQuestions([]);
      setTotal(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setFetchError(null);
    const params = new URLSearchParams({ limit: String(limit), offset: String(page * limit) });
    if (activeCategory) params.set("examType", activeCategory);
    if (activeCategory === "JAMB" && activeSubject) params.set("subjectId", activeSubject.id);
    if (activeCategory === "POST_UTME" && activeSchool) params.set("school", activeSchool);
    if (typeof activeYear === "number") params.set("year", String(activeYear));
    if (publishedFilter !== "") params.set("isPublished", publishedFilter);
    if (search) params.set("search", search);

    apiClient<{ questions: QuestionEntry[]; total: number }>(`/api/admin/questions?${params}`)
      .then((data) => {
        setQuestions(data.questions ?? []);
        setTotal(data.total ?? 0);
      })
      .catch((err) => { console.error("Failed to load questions", err); setFetchError("Could not load questions. Please refresh."); })
      .finally(() => setLoading(false));
  }, [page, publishedFilter, search, activeCategory, activeSubject, activeSchool, activeYear, subjectIdParam]);


  const totalPages = Math.ceil(total / limit);

  useEffect(() => {
    if (activeTab !== "flagged") return;
    setLoadingFlagged(true);
    apiClient<{ questions: QuestionEntry[] }>("/api/admin/questions?flagged=true&limit=500")
      .then((data) => setFlaggedQuestions(data.questions ?? []))
      .catch((err) => console.error("Failed to load flagged questions", err))
      .finally(() => setLoadingFlagged(false));
  }, [activeTab]);

  useEffect(() => {
    if (subjects.length === 0) return;
    const flaggedCount: Record<string, number> = {};
    for (const q of flaggedQuestions) {
      flaggedCount[q.subject.name] = (flaggedCount[q.subject.name] ?? 0) + 1;
    }
    setAnalyticsData(
      subjects.map((s) => ({
        subject: s.name,
        questions: s._count?.questions ?? 0,
        flagged: flaggedCount[s.name] ?? 0,
      }))
    );
    setLoadingAnalytics(false);
  }, [subjects, flaggedQuestions]);

  const flaggedBySubject = flaggedQuestions.reduce<Record<string, QuestionEntry[]>>((acc, q) => {
    const key = q.subject.name;
    if (!acc[key]) acc[key] = [];
    acc[key].push(q);
    return acc;
  }, {});

  function resetNavigation() {
    setActiveCategory(null);
    setActiveSubject(null);
    setActiveSchool(null);
    setActiveYear(null);
    setYears([]);
  }

  async function togglePublish(id: string, current: boolean) {
    try {
      await apiClient(`/api/admin/questions/${id}/publish`, {
        method: "PATCH",
        body: JSON.stringify({ isPublished: !current }),
      });
      setQuestions((prev) => prev.map((q) => q.id === id ? { ...q, isPublished: !current } : q));
    } catch (err) {
      console.error("Toggle publish failed", err);
      setFormError(err instanceof Error ? err.message : "Failed to update publish status.");
    }
  }

  async function handleBulkPublish(isPublished: boolean) {
    if (selectedIds.size === 0) return;
    setBulkPublishing(true);
    setBulkError("");
    setBulkNotice("");
    try {
      const res = await apiClient<{ updated: number; skippedFlagged?: number }>("/api/admin/questions/bulk/publish", {
        method: "PATCH",
        body: JSON.stringify({ ids: [...selectedIds], isPublished }),
      });
      // The API publishes only unflagged questions; flagged ones stay drafts until their flag is cleared.
      setQuestions((prev) =>
        prev.map((q) => (selectedIds.has(q.id) && !(isPublished && q.isFlagged) ? { ...q, isPublished } : q)),
      );
      const skipped = res.skippedFlagged ?? 0;
      if (skipped > 0) {
        setBulkNotice(
          `Published ${res.updated}. ${skipped} flagged ${skipped === 1 ? "question was" : "questions were"} left as ${skipped === 1 ? "a draft" : "drafts"}: check ${skipped === 1 ? "it" : "them"}, clear the flag, then publish.`,
        );
      }
      setSelectedIds(new Set());
    } catch (err) {
      console.error("Bulk publish failed", err);
      setBulkError(err instanceof Error ? err.message : `Failed to ${isPublished ? "publish" : "unpublish"} questions.`);
    } finally {
      setBulkPublishing(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds((prev) =>
      prev.size === questions.length ? new Set() : new Set(questions.map((q) => q.id))
    );
  }

  async function handleBulkDelete() {
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      await apiClient("/api/admin/questions/bulk", {
        method: "DELETE",
        body: JSON.stringify({ ids: [...selectedIds] }),
      });
      setQuestions((prev) => prev.filter((q) => !selectedIds.has(q.id)));
      setTotal((prev) => prev - selectedIds.size);
      setSelectedIds(new Set());
      setConfirmDelete(false);
    } catch (err) {
      console.error("Bulk delete failed", err);
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleBulkUnflag() {
    if (selectedIds.size === 0) return;
    setBulkUnflagging(true);
    try {
      await apiClient("/api/admin/questions/bulk/unflag", {
        method: "PATCH",
        body: JSON.stringify({ ids: [...selectedIds] }),
      });
      setQuestions((prev) => prev.map((q) =>
        selectedIds.has(q.id) ? { ...q, isFlagged: false, flagCount: 0 } : q
      ));
      setSelectedIds(new Set());
    } catch (err) {
      console.error("Bulk unflag failed", err);
    } finally {
      setBulkUnflagging(false);
    }
  }

  function openQuickEdit(q: QuestionEntry) {
    setQuickEditId(q.id);
    setQuickEditText(q.text);
    setQuickEditCorrect("");
  }

  async function saveQuickEdit(id: string) {
    if (!quickEditText.trim()) return;
    setQuickEditSaving(true);
    try {
      const body: Record<string, unknown> = { text: quickEditText.trim() };
      if (quickEditCorrect) body.correctOption = quickEditCorrect;
      await apiClient(`/api/admin/questions/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      setQuestions((prev) => prev.map((q) => q.id === id ? { ...q, text: quickEditText.trim() } : q));
      setQuickEditId(null);
    } catch (err) {
      console.error("Quick edit failed", err);
    } finally {
      setQuickEditSaving(false);
    }
  }

  async function handlePreview(id: string) {
    setLoadingPreview(id);
    try {
      const question = await apiClient<FullQuestionEntry>(`/api/admin/questions/${id}`);
      setPreviewQuestion(question);
    } catch (err) {
      console.error("Failed to load preview", err);
      setFormError(err instanceof Error ? err.message : "Failed to load question preview.");
    } finally {
      setLoadingPreview(null);
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await apiClient(`/api/admin/questions/${deleteId}`, { method: "DELETE" });
      setQuestions((prev) => prev.filter((q) => q.id !== deleteId));
      setTotal((prev) => prev - 1);
    } catch (err) {
      console.error("Failed to delete question", err);
      setFormError(err instanceof Error ? err.message : "Failed to delete question.");
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  }

  async function handleOpenEdit(id: string) {
    setLoadingEdit(id);
    try {
      const q = await apiClient<FullQuestionEntry>(`/api/admin/questions/${id}`);
      setEditQuestion(q);
      setEditForm({
        subjectId: q.subject.id,
        topicId: q.topic?.id ?? "",
        examType: q.examType ?? "",
        school: q.school ?? "",
        text: q.text,
        imageUrl: q.imageUrl ?? "",
        year: q.year ? String(q.year) : "",
        difficulty: q.difficulty,
        options: OPTION_LABELS.map((label) => {
          const opt = q.options.find((o) => o.label === label);
          return { label, text: opt?.text ?? "", isCorrect: opt?.isCorrect ?? false };
        }),
        explanation: q.explanation?.text ?? "",
      });
      setEditError("");
      // Only now leave create mode: closing it before the fetch resolved made
      // the builder vanish for a moment, and for good if the fetch failed.
      setShowForm(false);
    } catch (err) {
      console.error("Failed to load question for edit", err);
      setFormError(err instanceof Error ? err.message : "Failed to load question for editing.");
    } finally {
      setLoadingEdit(null);
    }
  }

  async function handleClearFlag(id: string) {
    try {
      await apiClient(`/api/admin/questions/${id}/resolve-flag`, { method: "PATCH" });
      setQuestions((prev) => prev.map((q) => q.id === id ? { ...q, isFlagged: false, flagCount: 0 } : q));
      setFlaggedQuestions((prev) => prev.filter((q) => q.id !== id));
    } catch (err) {
      console.error("Clear flag failed", err);
      setFormError(err instanceof Error ? err.message : "Failed to clear flag.");
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editQuestion) return;
    setEditError("");

    setFormError("");
    const issue = validateForm(editForm);
    if (issue) { setEditError(issue); return; }

    setEditSaving(true);
    const payload = basePayload(editForm);
    // Sent even when empty, so choosing "No topic" or removing the image clears it.
    payload.topicId = editForm.topicId || null;
    payload.imageUrl = editForm.imageUrl || "";

    try {
      await apiClient(`/api/admin/questions/${editQuestion.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to save.");
      setEditSaving(false);
      return;
    }
    setEditSaving(false);
    setEditQuestion(null);
    setPage(0);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");

    const issue = validateForm(form);
    if (issue) { setFormError(issue); return; }

    setSaving(true);
    const payload = { ...basePayload(form), subjectId: form.subjectId, sourceType: "MANUAL" } as Record<string, unknown>;
    if (form.topicId) payload.topicId = form.topicId;
    if (form.imageUrl) payload.imageUrl = form.imageUrl;

    try {
      await apiClient("/api/admin/questions", { method: "POST", body: JSON.stringify(payload) });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create question.");
      setSaving(false);
      return;
    }
    setSaving(false);
    setShowForm(false);
    setForm(emptyForm);
    setPage(0);
  }

  // ─── Breadcrumb helper ────────────────────────────────────────────────────
  const schoolLabel = activeSchool
    ? (SCHOOLS.find((s) => s.id === activeSchool)?.name ?? activeSchool)
    : null;

  const searching = search !== "";
  const searchScope = [
    activeCategory === "JAMB" ? "JAMB" : activeCategory === "POST_UTME" ? "Post-UTME" : null,
    activeCategory === "JAMB" ? activeSubject?.name : schoolLabel,
    typeof activeYear === "number" ? String(activeYear) : null,
  ].filter(Boolean).join(" / ");

  const canShowQuestions =
    searching ||
    !!subjectIdParam ||
    (activeCategory === "JAMB" && activeSubject && activeYear !== null) ||
    (activeCategory === "POST_UTME" && activeSchool && activeYear !== null);

  // The builder replaces the page body while a question is being written or edited.
  const builderOpen = showForm || editQuestion !== null;

  function openNewQuestion() {
    setEditQuestion(null);
    setFormError("");
    setForm({
      ...emptyForm,
      subjectId: activeCategory === "JAMB" && activeSubject ? activeSubject.id : "",
      examType: activeCategory ?? "",
      school: activeCategory === "POST_UTME" && activeSchool ? activeSchool : "",
      year: activeYear !== "unknown" && activeYear !== null ? String(activeYear) : "",
    });
    setShowForm(true);
  }

  function closeBuilder() {
    setShowForm(false);
    setEditQuestion(null);
    setForm(emptyForm);
    setFormError("");
    setEditError("");
  }

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight mb-2">Questions</h1>
          {activeTab === "questions" && (
            <div className="flex items-center gap-2 text-sm flex-wrap">
              <button
                onClick={resetNavigation}
                className={`hover:text-white transition-colors ${!activeCategory ? "text-white font-medium" : "text-slate-400"}`}
              >
                Categories
              </button>
              {activeCategory && (
                <>
                  <span className="text-slate-600">/</span>
                  <button
                    onClick={() => { setActiveSubject(null); setActiveSchool(null); setActiveYear(null); setYears([]); }}
                    className={`hover:text-white transition-colors ${!activeSubject && !activeSchool ? "text-white font-medium" : "text-slate-400"}`}
                  >
                    {activeCategory === "JAMB" ? "JAMB" : "Post-UTME"}
                  </button>
                </>
              )}
              {activeCategory === "JAMB" && activeSubject && (
                <>
                  <span className="text-slate-600">/</span>
                  <button
                    onClick={() => setActiveYear(null)}
                    className={`hover:text-white transition-colors ${activeYear === null ? "text-white font-medium" : "text-slate-400"}`}
                  >
                    {activeSubject.name}
                  </button>
                </>
              )}
              {activeCategory === "POST_UTME" && activeSchool && (
                <>
                  <span className="text-slate-600">/</span>
                  <button
                    onClick={() => setActiveYear(null)}
                    className={`hover:text-white transition-colors ${activeYear === null ? "text-white font-medium" : "text-slate-400"}`}
                  >
                    {SCHOOLS.find((s) => s.id === activeSchool)?.abbr ?? activeSchool}
                  </button>
                </>
              )}
              {activeYear !== null && (
                <>
                  <span className="text-slate-600">/</span>
                  <span className="text-white font-medium">
                    {activeYear === "unknown" ? "No Year" : activeYear}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {activeTab === "questions" && !builderOpen && (
            <div className="relative">
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") setSearchInput(""); }}
                placeholder="Search question or answer text…"
                aria-label="Search questions"
                className="w-72 max-w-full pl-3 pr-8 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
              />
              {searchInput && (
                <button
                  onClick={() => setSearchInput("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-1 text-slate-400 hover:text-white"
                >
                  ×
                </button>
              )}
            </div>
          )}
          {activeTab === "questions" && canShowQuestions && (
            <select
              value={publishedFilter}
              onChange={(e) => { setPublishedFilter(e.target.value); setPage(0); }}
              className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            >
              <option value="">All Questions</option>
              <option value="true">Published</option>
              <option value="false">Unpublished</option>
            </select>
          )}
          {activeTab === "questions" && !builderOpen && (
            <button
              onClick={openNewQuestion}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-sm font-medium transition-colors"
            >
              + New Question
            </button>
          )}
        </div>
      </div>

      {builderOpen && (
        <QuestionBuilder
          key={editQuestion?.id ?? "new"}
          mode={editQuestion ? "edit" : "create"}
          form={editQuestion ? editForm : form}
          setForm={editQuestion ? setEditForm : setForm}
          subjects={subjects}
          subjectName={editQuestion?.subject.name}
          error={editQuestion ? editError || formError : formError}
          saving={editQuestion ? editSaving : saving}
          onSubmit={editQuestion ? handleSaveEdit : handleCreate}
          onClose={closeBuilder}
          onUploadImage={handleImageUpload}
          questions={activeTab === "flagged" ? flaggedQuestions : questions}
          activeId={editQuestion?.id ?? null}
          loadingId={loadingEdit}
          onOpenQuestion={(id) => void handleOpenEdit(id)}
          onNew={openNewQuestion}
        />
      )}

      {/* Tabs */}
      <div className={`flex gap-1 p-1 bg-slate-800/60 border border-slate-700 rounded-xl w-fit ${builderOpen ? "hidden" : ""}`}>
        {(["questions", "flagged", "analytics"] as const).map((t) => (
          <button
            key={t}
            onClick={() => { setActiveTab(t); setShowForm(false); }}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors capitalize ${
              activeTab === t ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t === "flagged" ? (
              <span className="flex items-center gap-1.5">
                🚩 Flagged
                {flaggedQuestions.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-red-900/60 text-red-400 text-xs">{flaggedQuestions.length}</span>
                )}
              </span>
            ) : t === "questions" ? "Questions" : "Analytics"}
          </button>
        ))}
      </div>

      {/* ── Questions tab ─────────────────────────────────── */}
      {!builderOpen && activeTab === "questions" && (!searching && !activeCategory && !subjectIdParam ? (
        /* ── Category picker ─────────────────────────────── */
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-lg">
          <CategoryCard
            label="JAMB"
            description="Joint Admissions and Matriculation Board questions"
            color="#4F46E5"
            onClick={() => setActiveCategory("JAMB")}
          />
          <CategoryCard
            label="Post-UTME"
            description="University post-UTME screening questions"
            color="#D97706"
            onClick={() => setActiveCategory("POST_UTME")}
          />
        </div>
      ) : !searching && activeCategory === "JAMB" && !activeSubject ? (
        /* ── JAMB subject picker ─────────────────────────── */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-8">
          {subjects.map((sub, i) => (
            <div
              key={sub.id}
              className="flex flex-col items-center gap-3 cursor-pointer group"
              onClick={() => setActiveSubject(sub)}
            >
              <Folder
                color={SUBJECT_COLORS[i % SUBJECT_COLORS.length]}
                size={1.15}
              />
              <div className="text-center">
                <p className="text-white text-sm font-medium group-hover:text-brand-300 transition-colors">{sub.name}</p>
                <p className="text-slate-500 text-xs">{sub._count?.questions ?? 0} questions</p>
              </div>
            </div>
          ))}
        </div>
      ) : !searching && activeCategory === "POST_UTME" && !activeSchool ? (
        /* ── School picker ───────────────────────────────── */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-8">
          {SCHOOLS.map((s, i) => {
            const found = schools.find((x) => x.school === s.id);
            return (
              <div
                key={s.id}
                className="flex flex-col items-center gap-3 cursor-pointer group"
                onClick={() => setActiveSchool(s.id)}
              >
                <Folder
                  color={SCHOOL_COLORS[i % SCHOOL_COLORS.length]}
                  size={1.15}
                />
                <div className="text-center">
                  <p className="text-white text-sm font-bold group-hover:text-amber-300 transition-colors">{s.abbr}</p>
                  <p className="text-slate-400 text-xs">{s.name}</p>
                  <p className="text-slate-500 text-xs mt-0.5">{found?.count ?? 0} questions</p>
                </div>
              </div>
            );
          })}
        </div>
      ) : !searching && activeYear === null && !subjectIdParam ? (
        /* ── Year picker ─────────────────────────────────── */
        <div className="bg-slate-800/50 border border-slate-700 rounded-2xl p-6 flex flex-col items-center justify-center min-h-[300px]">
          <h2 className="text-lg font-medium text-white mb-6">
            Select a Year for{" "}
            {activeCategory === "JAMB" ? activeSubject?.name : schoolLabel}
          </h2>
          {years.length === 0 ? (
            <p className="text-slate-400 text-sm">No questions available.</p>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-3 max-w-2xl">
              {years.map((y) => (
                <button
                  key={y.year ?? "unknown"}
                  onClick={() => { setActiveYear(y.year ?? "unknown"); setPage(0); }}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
                >
                  <span className="font-medium text-sm">{y.year ?? "No Year"}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-900/50 text-slate-400 text-xs">{y.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* ── Questions list ──────────────────────────────── */
        <div className="bg-slate-800/50 border border-slate-700 rounded-2xl p-6">
          {searching && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-4 text-sm text-slate-400">
              <span>
                {loading ? "Searching" : `${total} ${total === 1 ? "match" : "matches"}`} for{" "}
                <span className="text-white">“{search}”</span> in {searchScope || "all questions"}
              </span>
              {searchScope && (
                <button onClick={resetNavigation} className="text-brand-400 hover:text-brand-300">
                  Search all questions
                </button>
              )}
            </div>
          )}
          {fetchError && (
            <p className="text-red-400 text-sm mb-4 bg-red-900/20 border border-red-800 rounded-lg px-4 py-2">{fetchError}</p>
          )}
          {bulkError && (
            <p role="alert" className="text-red-400 text-sm mb-4 bg-red-900/20 border border-red-800 rounded-lg px-4 py-2">{bulkError}</p>
          )}
          {bulkNotice && (
            <p role="status" className="text-amber-300 text-sm mb-4 bg-amber-900/20 border border-amber-800 rounded-lg px-4 py-2">
              {bulkNotice}
            </p>
          )}
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 mb-4 px-4 py-3 rounded-xl bg-brand-950/60 border border-brand-700/50">
              <span className="text-sm text-brand-300 font-semibold mr-1">{selectedIds.size} selected</span>
              <div className="w-px h-4 bg-brand-800 mx-1" />

              {/* Publish */}
              <button
                onClick={() => handleBulkPublish(true)}
                disabled={bulkPublishing || bulkDeleting || bulkUnflagging}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {bulkPublishing ? "Publishing…" : "Publish"}
              </button>

              {/* Unpublish */}
              <button
                onClick={() => handleBulkPublish(false)}
                disabled={bulkPublishing || bulkDeleting || bulkUnflagging}
                className="px-3 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                Unpublish
              </button>

              {/* Clear flags */}
              <button
                onClick={handleBulkUnflag}
                disabled={bulkPublishing || bulkDeleting || bulkUnflagging}
                className="px-3 py-1.5 rounded-lg bg-amber-700/70 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {bulkUnflagging ? "Unflagging…" : "Clear Flags"}
              </button>

              <div className="w-px h-4 bg-brand-800 mx-1" />

              {/* Delete — two-step confirm */}
              {confirmDelete ? (
                <>
                  <span className="text-xs text-red-400 font-medium">Delete {selectedIds.size} questions?</span>
                  <button
                    onClick={handleBulkDelete}
                    disabled={bulkDeleting}
                    className="px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-bold disabled:opacity-50 transition-colors"
                  >
                    {bulkDeleting ? "Deleting…" : "Yes, Delete"}
                  </button>
                  <button
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-600 text-slate-300 hover:bg-slate-700 text-xs font-medium transition-colors"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setConfirmDelete(true)}
                  disabled={bulkPublishing || bulkDeleting || bulkUnflagging}
                  className="px-3 py-1.5 rounded-lg bg-red-900/50 hover:bg-red-800/70 text-red-400 hover:text-red-300 text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  Delete
                </button>
              )}

              <button
                onClick={() => { setSelectedIds(new Set()); setConfirmDelete(false); }}
                className="ml-auto text-slate-400 hover:text-slate-200 text-xs"
              >
                Clear selection
              </button>
            </div>
          )}
          {loading ? (
            <p className="text-slate-400 text-sm py-8 text-center">Loading…</p>
          ) : questions.length === 0 ? (
            <p className="text-slate-400 text-sm py-8 text-center">No questions found.</p>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-800">
                {questions.map((q) => (
                  <div key={q.id} className="py-3 space-y-2">
                    <p className="text-white text-sm line-clamp-2">{q.text}</p>
                    {searching && <p className="text-xs text-slate-500">{questionPlace(q)}</p>}
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <span className={`font-medium ${difficultyColors[q.difficulty] ?? "text-slate-400"}`}>{q.difficulty}</span>
                      <span className="text-slate-500">{q.year ?? "No year"}</span>
                      {q.isFlagged && <span className="text-red-400">🚩{q.flagCount}</span>}
                      <button onClick={() => togglePublish(q.id, q.isPublished)}
                        className={`px-2 py-0.5 rounded-full font-medium ${q.isPublished ? "bg-emerald-900/30 text-emerald-400" : "bg-slate-700 text-slate-400"}`}>
                        {q.isPublished ? "Published" : "Draft"}
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <button onClick={() => handleOpenEdit(q.id)} disabled={loadingEdit === q.id}
                        className="px-2.5 py-1 rounded bg-brand-900/30 text-brand-400 text-xs font-medium disabled:opacity-50">
                        {loadingEdit === q.id ? "…" : "Edit"}
                      </button>
                      <button onClick={() => handlePreview(q.id)} disabled={loadingPreview === q.id}
                        className="px-2.5 py-1 rounded bg-slate-700 text-slate-300 text-xs font-medium disabled:opacity-50">
                        {loadingPreview === q.id ? "…" : "Preview"}
                      </button>
                      {q.isFlagged && (
                        <button onClick={() => handleClearFlag(q.id)}
                          className="px-2.5 py-1 rounded bg-amber-900/30 text-amber-400 text-xs font-medium">Unflag</button>
                      )}
                      <button onClick={() => setDeleteId(q.id)}
                        className="px-2.5 py-1 rounded bg-red-900/30 text-red-400 text-xs font-medium">Del</button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-700 text-slate-400">
                      <th className="pb-3 pr-3 w-8">
                        <input
                          type="checkbox"
                          checked={questions.length > 0 && selectedIds.size === questions.length}
                          onChange={toggleSelectAll}
                          className="rounded border-slate-600 bg-slate-800 text-brand-500 cursor-pointer"
                        />
                      </th>
                      <th className="pb-3 font-medium">Question</th>
                      <th className="pb-3 font-medium">Topic</th>
                      <th className="pb-3 font-medium">Difficulty</th>
                      <th className="pb-3 font-medium">Year</th>
                      <th className="pb-3 font-medium text-right">Status</th>
                      <th className="pb-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {questions.map((q, i) => (
                      <Fragment key={q.id}>
                      <tr
                        className={`${i < questions.length - 1 ? "border-b border-slate-800" : ""} ${q.isFlagged ? "bg-red-950/20" : ""} ${selectedIds.has(q.id) ? "bg-brand-950/20" : ""} hover:bg-slate-800/50 transition-colors`}>
                        <td className="py-3 pr-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(q.id)}
                            onChange={() => toggleSelect(q.id)}
                            className="rounded border-slate-600 bg-slate-800 text-brand-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 text-white max-w-xs">
                          <p className="truncate" title={q.text}>{q.text}</p>
                          {searching && <p className="text-xs text-slate-500 mt-0.5">{questionPlace(q)}</p>}
                        </td>
                        <td className="py-3 text-slate-500">{q.topic ? q.topic.name : "—"}</td>
                        <td className={`py-3 font-medium ${difficultyColors[q.difficulty] ?? "text-slate-400"}`}>{q.difficulty}</td>
                        <td className="py-3 text-slate-400">{q.year ?? "—"}</td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {q.isFlagged && <span title={`Flagged ${q.flagCount}x`} className="text-xs text-red-400 mr-1">🚩{q.flagCount > 1 ? q.flagCount : ""}</span>}
                            <button onClick={() => togglePublish(q.id, q.isPublished)}
                              className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${q.isPublished ? "bg-emerald-900/30 text-emerald-400 hover:bg-emerald-900/50" : "bg-slate-700 text-slate-400 hover:bg-slate-600"}`}>
                              {q.isPublished ? "Published" : "Unpublished"}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => quickEditId === q.id ? setQuickEditId(null) : openQuickEdit(q)}
                              className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                                quickEditId === q.id
                                  ? "bg-amber-900/40 text-amber-400"
                                  : "bg-amber-900/20 text-amber-500 hover:bg-amber-900/40"
                              }`}
                            >
                              Quick Fix
                            </button>
                            <button onClick={() => handleOpenEdit(q.id)} disabled={loadingEdit === q.id}
                              className="inline-flex items-center px-2.5 py-1 rounded bg-brand-900/30 text-brand-400 hover:bg-brand-900/50 text-xs font-medium transition-colors disabled:opacity-50">
                              {loadingEdit === q.id ? "…" : "Edit"}
                            </button>
                            <button onClick={() => handlePreview(q.id)} disabled={loadingPreview === q.id}
                              className="inline-flex items-center px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs font-medium transition-colors disabled:opacity-50">
                              {loadingPreview === q.id ? "..." : "Preview"}
                            </button>
                            {q.isFlagged && (
                              <button onClick={() => handleClearFlag(q.id)}
                                className="inline-flex items-center px-2.5 py-1 rounded bg-red-900/30 text-red-400 hover:bg-red-900/50 text-xs font-medium transition-colors">Unflag</button>
                            )}
                            <button onClick={() => setDeleteId(q.id)}
                              className="inline-flex items-center px-2.5 py-1 rounded bg-red-900/30 text-red-400 hover:bg-red-900/50 hover:text-red-300 text-xs font-medium transition-colors">Del</button>
                          </div>
                        </td>
                      </tr>
                      {quickEditId === q.id && (
                        <tr key={`${q.id}-qe`} className="border-b border-slate-800 bg-amber-950/10">
                          <td colSpan={8} className="px-2 py-3">
                            <div className="flex flex-col gap-2">
                              <textarea
                                value={quickEditText}
                                onChange={(e) => setQuickEditText(e.target.value)}
                                rows={3}
                                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-amber-700/40 text-slate-200 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                                placeholder="Question text…"
                                autoFocus
                              />
                              <div className="flex items-center gap-3">
                                <span className="text-xs text-slate-400">Correct answer:</span>
                                {["A","B","C","D"].map((l) => (
                                  <button key={l} onClick={() => setQuickEditCorrect(l)}
                                    className={`w-7 h-7 rounded-full text-xs font-bold transition-colors ${
                                      quickEditCorrect === l
                                        ? "bg-emerald-600 text-white"
                                        : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                                    }`}>{l}</button>
                                ))}
                                <span className="text-xs text-slate-500 ml-1">(leave blank to keep current)</span>
                                <div className="flex gap-2 ml-auto">
                                  <button onClick={() => saveQuickEdit(q.id)} disabled={quickEditSaving}
                                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors">
                                    {quickEditSaving ? "Saving…" : "Save"}
                                  </button>
                                  <button onClick={() => setQuickEditId(null)}
                                    className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-400 hover:bg-slate-800 text-xs transition-colors">
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between mt-6 pt-4 border-t border-slate-700">
                  <p className="text-sm text-slate-400">
                    {page * limit + 1}–{Math.min((page + 1) * limit, total)} of {total} questions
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
      ))}

      {/* ── Flagged tab ────────────────────────────────────── */}
      {!builderOpen && activeTab === "flagged" && (
        <div className="space-y-6">
          {loadingFlagged ? (
            <p className="text-slate-400 text-sm py-8 text-center">Loading…</p>
          ) : flaggedQuestions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500 gap-2">
              <span className="text-3xl">🎉</span>
              <p className="text-sm">No flagged questions</p>
            </div>
          ) : (
            Object.entries(flaggedBySubject).map(([subjectName, qs]) => (
              <div key={subjectName} className="bg-slate-800/50 border border-slate-700 rounded-2xl overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-700 flex items-center justify-between">
                  <h3 className="font-semibold text-white">{subjectName}</h3>
                  <span className="text-xs text-red-400 bg-red-900/20 px-2 py-0.5 rounded-full">{qs.length} flagged</span>
                </div>
                <div className="divide-y divide-slate-800">
                  {qs.map((q) => (
                    <div
                      key={q.id}
                      ref={highlightId === q.id ? highlightRef : null}
                      className={`px-5 py-3 flex items-start gap-4 transition-colors ${
                        highlightId === q.id ? "bg-brand-900/30 ring-1 ring-brand-500/50" : ""
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-white truncate">{q.text}</p>
                        <div className="flex items-center gap-3 mt-1 flex-wrap">
                          <span className="text-xs text-slate-500">{q.year ?? "No year"}</span>
                          <span className={`text-xs font-medium ${difficultyColors[q.difficulty] ?? "text-slate-400"}`}>{q.difficulty}</span>
                          <span className="text-xs text-red-400">🚩 {q.flagCount}×</span>
                          {q.examType && (
                            <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                              q.examType === "POST_UTME" ? "bg-amber-900/30 text-amber-400" : "bg-brand-900/30 text-brand-400"
                            }`}>
                              {q.examType === "POST_UTME" ? (q.school ? `Post-UTME · ${q.school}` : "Post-UTME") : q.examType}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button onClick={() => handleOpenEdit(q.id)} disabled={loadingEdit === q.id}
                          className="inline-flex items-center px-2.5 py-1 rounded bg-brand-900/30 text-brand-400 hover:bg-brand-900/50 text-xs font-medium transition-colors disabled:opacity-50">
                          {loadingEdit === q.id ? "…" : "Edit"}
                        </button>
                        <button onClick={() => handlePreview(q.id)} disabled={loadingPreview === q.id}
                          className="inline-flex items-center px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs font-medium transition-colors disabled:opacity-50">
                          {loadingPreview === q.id ? "…" : "Preview"}
                        </button>
                        <button onClick={() => handleClearFlag(q.id)}
                          className="inline-flex items-center px-2.5 py-1 rounded bg-amber-900/30 text-amber-400 hover:bg-amber-900/50 text-xs font-medium transition-colors">
                          Unflag
                        </button>
                        <button onClick={() => setDeleteId(q.id)}
                          className="inline-flex items-center px-2.5 py-1 rounded bg-red-900/30 text-red-400 hover:bg-red-900/50 text-xs font-medium transition-colors">
                          Del
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ── Analytics tab ──────────────────────────────────── */}
      {!builderOpen && activeTab === "analytics" && (
        <div className="space-y-6">
          {loadingAnalytics ? (
            <p className="text-slate-400 text-sm py-8 text-center">Loading…</p>
          ) : (
            <>
              <div className="glass-panel border border-slate-200 dark:border-slate-800 p-6 rounded-2xl">
                <h2 className="text-lg font-bold mb-1">Questions per Subject</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">Total questions in the question bank</p>
                <MiniBarChart
                  data={analyticsData.map((d) => ({ label: d.subject, count: d.questions }))}
                  valueKey="count"
                  color="brand"
                  emptyMessage="No data"
                />
              </div>
              <div className="glass-panel border border-slate-200 dark:border-slate-800 p-6 rounded-2xl">
                <h2 className="text-lg font-bold mb-1">Flagged per Subject</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">Questions currently flagged by students</p>
                <MiniBarChart
                  data={analyticsData.map((d) => ({ label: d.subject, count: d.flagged }))}
                  valueKey="count"
                  color="amber"
                  emptyMessage="No flagged questions"
                />
              </div>
              <div className="overflow-x-auto bg-slate-800/50 border border-slate-700 rounded-2xl">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-700 text-slate-400">
                      <th className="px-5 py-3 font-medium">Subject</th>
                      <th className="px-5 py-3 font-medium text-right">Total</th>
                      <th className="px-5 py-3 font-medium text-right">Flagged</th>
                      <th className="px-5 py-3 font-medium text-right">Flag rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analyticsData.map((d, i) => (
                      <tr key={d.subject} className={i < analyticsData.length - 1 ? "border-b border-slate-800" : ""}>
                        <td className="px-5 py-3 text-white font-medium">{d.subject}</td>
                        <td className="px-5 py-3 text-slate-300 text-right">{d.questions.toLocaleString()}</td>
                        <td className="px-5 py-3 text-right">
                          <span className={d.flagged > 0 ? "text-red-400" : "text-slate-500"}>{d.flagged}</span>
                        </td>
                        <td className="px-5 py-3 text-slate-400 text-right text-xs">
                          {d.questions > 0 ? `${((d.flagged / d.questions) * 100).toFixed(1)}%` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Preview Modal */}
      {previewQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 md:p-6 border-b border-slate-700 flex justify-between items-start shrink-0">
              <div>
                <h3 className="text-xl font-bold text-white mb-1">Question Preview</h3>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">{previewQuestion.subject.name}</span>
                  {previewQuestion.topic && (
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">{previewQuestion.topic.name}</span>
                  )}
                  <span className={`px-2 py-0.5 rounded bg-slate-800 ${difficultyColors[previewQuestion.difficulty]}`}>
                    {previewQuestion.difficulty}
                  </span>
                  {previewQuestion.year && (
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">{previewQuestion.year}</span>
                  )}
                  {previewQuestion.examType && (
                    <span className={`px-2 py-0.5 rounded font-medium ${
                      previewQuestion.examType === "POST_UTME" ? "bg-amber-900/30 text-amber-400" : "bg-brand-900/30 text-brand-400"
                    }`}>
                      {previewQuestion.examType === "POST_UTME"
                        ? (previewQuestion.school ? `Post-UTME · ${previewQuestion.school}` : "Post-UTME")
                        : previewQuestion.examType}
                    </span>
                  )}
                </div>
              </div>
              <button onClick={() => setPreviewQuestion(null)} className="text-slate-400 hover:text-white transition-colors">✕</button>
            </div>
            <div className="p-4 md:p-6 overflow-y-auto space-y-6">
              <div className="text-white text-lg leading-relaxed">
                <MathText text={previewQuestion.text} />
              </div>
              {previewQuestion.imageUrl && (
                <img src={previewQuestion.imageUrl} alt="Question image" className="rounded-xl border border-slate-700 max-h-64 object-contain" />
              )}
              <div className="space-y-3">
                {previewQuestion.options.map((opt) => (
                  <div key={opt.id}
                    className={`flex items-center gap-3 p-3 rounded-xl border ${
                      opt.isCorrect ? "bg-emerald-900/20 border-emerald-800/50" : "bg-slate-800/50 border-slate-700"
                    }`}>
                    <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-sm font-bold ${
                      opt.isCorrect ? "bg-emerald-600 text-white" : "bg-slate-700 text-slate-300"
                    }`}>{opt.label}</span>
                    <span className={`text-sm flex-1 ${opt.isCorrect ? "text-emerald-50" : "text-slate-300"}`}>
                      <MathText text={opt.text} />
                    </span>
                    {opt.isCorrect && (
                      <span className="shrink-0 text-emerald-400 text-xs font-bold uppercase tracking-wider bg-emerald-900/50 px-2 py-1 rounded">
                        Correct Answer
                      </span>
                    )}
                  </div>
                ))}
              </div>
              {previewQuestion.explanation && (
                <div className="p-4 rounded-xl bg-brand-900/20 border border-brand-800/30 space-y-2">
                  <h4 className="text-xs font-bold text-brand-400 uppercase tracking-wider">Explanation</h4>
                  <p className="text-sm text-brand-100">
                    <MathText text={previewQuestion.explanation.text} />
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm overflow-hidden p-6 text-center space-y-6 flex flex-col">
            <div className="mx-auto w-12 h-12 rounded-full bg-red-900/30 flex items-center justify-center shrink-0">
              <span className="text-red-500 text-xl">⚠️</span>
            </div>
            <div>
              <h3 className="text-xl font-bold text-white mb-2">Delete Question</h3>
              <p className="text-slate-400 text-sm">Are you sure you want to delete this question? This action cannot be undone.</p>
            </div>
            <div className="flex gap-3 justify-center">
              <button onClick={() => setDeleteId(null)} disabled={deleting}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition-colors disabled:opacity-50">
                Cancel
              </button>
              <button onClick={handleDelete} disabled={deleting}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium transition-colors disabled:opacity-50">
                {deleting ? "Deleting…" : "Yes, delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Category card ────────────────────────────────────────────────────────────

function CategoryCard({
  label,
  description,
  color,
  onClick,
}: {
  label: string;
  description: string;
  color: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex flex-col items-center gap-4 p-6 rounded-2xl bg-slate-800/60 border border-slate-700 hover:border-slate-500 transition-all group text-center w-full"
    >
      <Folder color={color} size={1.3} />
      <div>
        <p className="text-white font-bold text-base group-hover:text-white">{label}</p>
        <p className="text-slate-400 text-xs mt-1">{description}</p>
      </div>
    </button>
  );
}
