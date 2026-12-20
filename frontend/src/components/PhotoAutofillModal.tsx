import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SheetRow } from "../firebase/data";
import {
  matchExtractedEntriesToRows,
  scanMilkSheetPhoto,
  type ExtractedRegisterEntry,
  type OcrMatchedItem,
  type OcrProgressUpdate,
  type OcrTargetShift,
  type OcrUnmatchedLine
} from "../utils/ocrMilkSheet";

export type PhotoAutofillUpdate = {
  rowSerialNumber: number;
  value: number;
};

type PhotoAutofillModalProps = {
  open: boolean;
  onClose: () => void;
  rows: SheetRow[];
  startDay: number;
  dayCount: number;
  defaultDayIndex: number;
  defaultShift: "All" | "M" | "E";
  onApply: (dayIndex: number, updates: PhotoAutofillUpdate[]) => void;
};

function PhotoAutofillModal({
  open,
  onClose,
  rows,
  startDay,
  dayCount,
  defaultDayIndex,
  defaultShift,
  onApply
}: PhotoAutofillModalProps) {
  const [targetDayIndex, setTargetDayIndex] = useState(defaultDayIndex);
  const [targetShift, setTargetShift] = useState<OcrTargetShift>(
    defaultShift === "E" ? "E" : "M"
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<OcrProgressUpdate>({ status: "", progress: 0 });
  const [error, setError] = useState("");
  const [hasScanned, setHasScanned] = useState(false);
  const [detectedDate, setDetectedDate] = useState<string | undefined>(undefined);
  const [detectedShift, setDetectedShift] = useState<"M" | "E" | undefined>(undefined);
  const [matched, setMatched] = useState<OcrMatchedItem[]>([]);
  const [unmatched, setUnmatched] = useState<OcrUnmatchedLine[]>([]);
  const [lastEntries, setLastEntries] = useState<ExtractedRegisterEntry[]>([]);
  const [rawText, setRawText] = useState("");
  const [showRawText, setShowRawText] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTargetDayIndex(Math.min(Math.max(0, defaultDayIndex), Math.max(0, dayCount - 1)));
      setTargetShift(defaultShift === "E" ? "E" : defaultShift === "M" ? "M" : "All");
      setError("");
    }
  }, [open, defaultDayIndex, defaultShift, dayCount]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const selectableRows = useMemo(() => {
    return rows.filter((row) => {
      if (!row.customerName.trim()) return false;
      if (targetShift === "All") return true;
      return row.shift.trim().toUpperCase() === targetShift;
    });
  }, [rows, targetShift]);

  const resetResults = () => {
    setHasScanned(false);
    setDetectedDate(undefined);
    setDetectedShift(undefined);
    setMatched([]);
    setUnmatched([]);
    setLastEntries([]);
    setRawText("");
    setError("");
    setShowRawText(false);
  };

  const handleClose = () => {
    if (scanning) return;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    resetResults();
    onClose();
  };

  const runScan = async (file: File, dayIdx: number, shift: OcrTargetShift) => {
    setScanning(true);
    setError("");
    setHasScanned(false);
    setProgress({ status: "Starting register scan…", progress: 0.05 });

    try {
      const result = await scanMilkSheetPhoto(
        file,
        rows,
        dayIdx,
        shift,
        (update) => setProgress(update)
      );

      // Auto-select target day & shift if detected from header (दिनांक / समय)
      if (result.detectedDayNumber !== undefined) {
        const candidateIdx = result.detectedDayNumber - startDay;
        if (candidateIdx >= 0 && candidateIdx < dayCount) {
          setTargetDayIndex(candidateIdx);
        }
      }
      if (result.detectedShift) {
        setTargetShift(result.detectedShift);
      }

      setDetectedDate(result.detectedDate);
      setDetectedShift(result.detectedShift);
      setLastEntries(result.entries);
      setMatched(result.matched);
      setUnmatched(result.unmatched);
      setRawText(result.rawText);
      setHasScanned(true);
    } catch (scanError) {
      const msg = scanError instanceof Error ? scanError.message : "Scan failed.";
      if (msg === "MISSING_SCAN_SERVER_URL") {
        setError("Scan backend is not configured. Set VITE_RESET_SERVER_URL in frontend/.env.");
      } else {
        setError(msg);
      }
    } finally {
      setScanning(false);
    }
  };

  const handleFileChange = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image file (JPG, PNG, WebP).");
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    const nextPreview = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(nextPreview);
    resetResults();
    void runScan(file, targetDayIndex, targetShift);
  };

  const toggleMatched = (id: string) => {
    setMatched((current) =>
      current.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item))
    );
  };

  const updateMatchedValue = (id: string, raw: string) => {
    const parsed = Number.parseFloat(raw);
    setMatched((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              suggestedValue: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
            }
          : item
      )
    );
  };

  const updateUnmatchedValue = (id: string, raw: string) => {
    const parsed = Number.parseFloat(raw);
    setUnmatched((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              suggestedValue: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
            }
          : item
      )
    );
  };

  const assignUnmatchedRow = (id: string, serialStr: string) => {
    const serial = serialStr ? Number.parseInt(serialStr, 10) : "";
    setUnmatched((current) =>
      current.map((item) =>
        item.id === id ? { ...item, assignedRowSerialNumber: serial } : item
      )
    );
  };

  const selectedMatchedCount = matched.filter((item) => item.selected).length;
  const assignedUnmatchedCount = unmatched.filter(
    (item) => typeof item.assignedRowSerialNumber === "number"
  ).length;
  const totalApplyCount = selectedMatchedCount + assignedUnmatchedCount;

  const handleApply = () => {
    const updates: PhotoAutofillUpdate[] = [];

    for (const item of matched) {
      if (item.selected) {
        updates.push({
          rowSerialNumber: item.rowSerialNumber,
          value: item.suggestedValue
        });
      }
    }

    for (const item of unmatched) {
      if (typeof item.assignedRowSerialNumber === "number") {
        updates.push({
          rowSerialNumber: item.assignedRowSerialNumber,
          value: item.suggestedValue
        });
      }
    }

    if (updates.length === 0) return;

    onApply(targetDayIndex, updates);
    handleClose();
  };

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[160] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4"
      style={{
        paddingTop: "max(0.75rem, var(--safe-area-inset-top))",
        paddingBottom: "max(0.75rem, var(--safe-area-inset-bottom))"
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-autofill-title"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl dark:border dark:border-[#444] dark:bg-[#212121]"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 dark:border-white/10 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                />
                <circle cx="12" cy="13" r="3" strokeWidth={2} />
              </svg>
            </span>
            <div>
              <h3
                id="photo-autofill-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Scan Register (नाम &amp; मूल्य)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Handwritten Hindi register · Extracts Name &amp; मूल्य
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={scanning}
            aria-label="Close photo scanner"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-500 hover:bg-slate-200 disabled:opacity-50 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-white/20"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Target Day & Shift */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                Target Day
              </label>
              <select
                value={targetDayIndex}
                onChange={(event) => {
                  const nextDay = Number.parseInt(event.target.value, 10);
                  setTargetDayIndex(nextDay);
                  if (hasScanned && lastEntries.length > 0 && !scanning) {
                    const rematched = matchExtractedEntriesToRows(lastEntries, rows, nextDay, targetShift);
                    setMatched(rematched.matched);
                    setUnmatched(rematched.unmatched);
                  }
                }}
                disabled={scanning}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 dark:border-[#555] dark:bg-[#1a1a1a] dark:text-white"
              >
                {Array.from({ length: dayCount }, (_, i) => (
                  <option key={i} value={i}>
                    Day {startDay + i}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                Shift
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { value: "M", label: "Morning" },
                    { value: "E", label: "Evening" },
                    { value: "All", label: "All" }
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={scanning}
                    onClick={() => {
                      setTargetShift(option.value);
                      if (hasScanned && lastEntries.length > 0 && !scanning) {
                        const rematched = matchExtractedEntriesToRows(lastEntries, rows, targetDayIndex, option.value);
                        setMatched(rematched.matched);
                        setUnmatched(rematched.unmatched);
                      }
                    }}
                    className={`h-10 rounded-xl border text-xs font-bold transition touch-manipulation ${
                      targetShift === option.value
                        ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-500/20 dark:text-brand-300"
                        : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#555] dark:bg-[#1a1a1a] dark:text-slate-300"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Hidden Inputs */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              handleFileChange(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => {
              handleFileChange(event.target.files?.[0]);
              event.target.value = "";
            }}
          />

          {/* Upload Buttons & Preview */}
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5 dark:border-[#555] dark:bg-[#1a1a1a]/60">
            {previewUrl ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <img
                  src={previewUrl}
                  alt="Uploaded dairy register preview"
                  className="h-28 w-full rounded-xl border border-slate-200 object-cover dark:border-[#444] sm:w-28"
                />
                <div className="flex flex-1 flex-col gap-2">
                  <p className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {selectedFile?.name || "Selected photo"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-[#555] dark:bg-[#2a2a2a] dark:text-slate-200"
                    >
                      Change Photo
                    </button>
                    {selectedFile ? (
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => void runScan(selectedFile, targetDayIndex, targetShift)}
                        className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        {hasScanned ? "Re-scan" : "Scan Photo"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-3 text-center">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Upload your <b>दुग्ध खरीद रजिस्टर</b> photo. Both left &amp; right tables are scanned to fill each customer&apos;s <b>मूल्य</b> for the day.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-brand-500 px-4 py-2 text-xs font-bold text-white shadow-sm active:scale-95 touch-manipulation"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                      />
                      <circle cx="12" cy="13" r="3" strokeWidth={2} />
                    </svg>
                    Take Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50 active:scale-95 touch-manipulation dark:border-[#555] dark:bg-[#2a2a2a] dark:text-slate-100"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                      />
                    </svg>
                    Choose Image
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Progress */}
          {scanning ? (
            <div className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-800/60 dark:bg-sky-950/30">
              <div className="flex items-center justify-between text-xs font-semibold text-sky-800 dark:text-sky-200">
                <span>{progress.status || "Scanning…"}</span>
                <span>{Math.round(progress.progress * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-sky-200/70 dark:bg-sky-900">
                <div
                  className="h-full rounded-full bg-sky-600 transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.round(progress.progress * 100))}%` }}
                />
              </div>
            </div>
          ) : null}

          {/* Error */}
          {error ? (
            <div className="break-words rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          ) : null}

          {/* Results */}
          {hasScanned ? (
            <div className="space-y-3">
              {(detectedDate || detectedShift) ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <span>Detected header:</span>
                  {detectedDate ? <span className="rounded bg-white/80 px-1.5 py-0.5 dark:bg-white/10">दिनांक {detectedDate}</span> : null}
                  {detectedShift ? (
                    <span className="rounded bg-white/80 px-1.5 py-0.5 dark:bg-white/10">
                      {detectedShift === "M" ? "सुबह (Morning)" : "शाम (Evening)"}
                    </span>
                  ) : null}
                </div>
              ) : null}

              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {matched.length} matched · {unmatched.length} unmatched
                </p>
                {rawText ? (
                  <button
                    type="button"
                    onClick={() => setShowRawText((v) => !v)}
                    className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                  >
                    {showRawText ? "Hide extracted list" : "Show extracted list"}
                  </button>
                ) : null}
              </div>

              {showRawText ? (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700 dark:border-[#444] dark:bg-[#151515] dark:text-slate-300">
                  {rawText}
                </pre>
              ) : null}

              {matched.length === 0 && unmatched.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                  No customer &amp; मूल्य rows were detected. Try a sharper, straight-on photo of the register page.
                </div>
              ) : null}

              {matched.length > 0 ? (
                <div className="space-y-2">
                  {matched.map((item) => (
                    <div
                      key={item.id}
                      className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition ${
                        item.needsReview
                          ? "border-amber-400 bg-amber-50/70 dark:border-amber-600/80 dark:bg-amber-950/30"
                          : item.selected
                          ? "border-emerald-300 bg-emerald-50/50 dark:border-emerald-700/60 dark:bg-emerald-950/20"
                          : "border-slate-200 bg-white opacity-75 dark:border-[#444] dark:bg-[#1a1a1a]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() => toggleMatched(item.id)}
                        className="h-4 w-4 shrink-0 accent-emerald-600"
                        aria-label={`Apply मूल्य for ${item.customerName}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {item.customerName}
                          </span>
                          <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-white/10 dark:text-slate-300">
                            {item.shift}
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          Now: {item.currentValue} · &ldquo;{item.ocrName}&rdquo;
                          {item.ocrLatinName ? ` (${item.ocrLatinName})` : ""} · {item.matchScore}%
                          {item.parts.length > 1 ? ` · Sum: ${item.parts.join(" + ")}` : ""}
                        </p>
                        {item.needsReview && item.reviewReason ? (
                          <p className="mt-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            ⚠ {item.reviewReason}
                          </p>
                        ) : null}
                      </div>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={item.suggestedValue}
                        onChange={(event) => updateMatchedValue(item.id, event.target.value)}
                        className="h-9 w-20 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-right text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 dark:border-[#555] dark:bg-[#2a2a2a] dark:text-white"
                      />
                    </div>
                  ))}
                </div>
              ) : null}

              {unmatched.length > 0 ? (
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Unmatched rows (assign manually)
                  </p>
                  {unmatched.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/40 p-2.5 dark:border-amber-800/50 dark:bg-amber-950/20"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                            &ldquo;{item.ocrName}&rdquo;
                            {item.ocrLatinName ? (
                              <span className="text-slate-500 dark:text-slate-400">
                                {" "}
                                ({item.ocrLatinName})
                              </span>
                            ) : null}
                          </span>
                          {item.parts.length > 1 ? (
                            <span className="text-[10px] text-amber-700 dark:text-amber-300">
                              Sum: {item.parts.join(" + ")}
                            </span>
                          ) : null}
                        </div>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={item.suggestedValue}
                          onChange={(event) => updateUnmatchedValue(item.id, event.target.value)}
                          className="h-8 w-20 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-right text-xs font-bold text-slate-900 dark:border-[#555] dark:bg-[#2a2a2a] dark:text-white"
                        />
                      </div>
                      <select
                        value={item.assignedRowSerialNumber}
                        onChange={(event) => assignUnmatchedRow(item.id, event.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 dark:border-[#555] dark:bg-[#1a1a1a] dark:text-white"
                      >
                        <option value="">Skip this row…</option>
                        {selectableRows.map((row) => (
                          <option key={row.serialNumber} value={row.serialNumber}>
                            {row.customerName} ({row.shift || "—"})
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3 dark:border-white/10 sm:px-5">
          <button
            type="button"
            onClick={handleClose}
            disabled={scanning}
            className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-[#444] dark:text-slate-200 dark:hover:bg-[#2a2a2a]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={scanning || totalApplyCount === 0}
            className="min-h-[42px] rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            Apply Selected ({totalApplyCount})
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default PhotoAutofillModal;
