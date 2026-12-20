import type { SheetRow } from "../firebase/data";

export type OcrTargetShift = "M" | "E" | "All";

export type OcrProgressUpdate = {
  status: string;
  progress: number;
};

export type ExtractedRegisterEntry = {
  nameHindi: string;
  nameEnglish: string;
  mulya: number;
  liters?: number;
  side?: "left" | "right";
};

export type OcrMatchedItem = {
  id: string;
  rowSerialNumber: number;
  customerName: string;
  shift: string;
  currentValue: number;
  suggestedValue: number;
  parts: number[];
  matchScore: number;
  rawLine: string;
  ocrName: string;
  ocrLatinName?: string;
  needsReview?: boolean;
  reviewReason?: string;
  selected: boolean;
};

export type OcrUnmatchedLine = {
  id: string;
  rawLine: string;
  ocrName: string;
  ocrLatinName?: string;
  suggestedValue: number;
  parts: number[];
  needsReview?: boolean;
  reviewReason?: string;
  assignedRowSerialNumber: number | "";
};

export type OcrScanResult = {
  rawText: string;
  detectedDate?: string;
  detectedDayNumber?: number;
  detectedShift?: "M" | "E";
  entries: ExtractedRegisterEntry[];
  matched: OcrMatchedItem[];
  unmatched: OcrUnmatchedLine[];
  engine: "gemini-server";
};

export type ScanCropMode = "header" | "table" | "full";

// Sanity bounds for Indian cow/buffalo milk price per liter (₹/L)
const MIN_REASONABLE_RATE_PER_LITER = 25;
const MAX_REASONABLE_RATE_PER_LITER = 120;

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9"
};

function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

const DEVANAGARI_INDEPENDENT_VOWELS: Record<string, string> = {
  "अ": "a",
  "आ": "aa",
  "इ": "i",
  "ई": "ee",
  "उ": "u",
  "ऊ": "oo",
  "ऋ": "ri",
  "ए": "e",
  "ऐ": "ai",
  "ओ": "o",
  "औ": "au",
  "ऑ": "o",
  "ऍ": "e"
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  "ा": "a",
  "ि": "i",
  "ी": "ee",
  "ु": "u",
  "ू": "oo",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ॉ": "o",
  "ॅ": "e"
};

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  "क": "k",
  "ख": "kh",
  "ग": "g",
  "घ": "gh",
  "ङ": "n",
  "च": "ch",
  "छ": "chh",
  "ज": "j",
  "झ": "jh",
  "ञ": "n",
  "ट": "t",
  "ठ": "th",
  "ड": "d",
  "ढ": "dh",
  "ण": "n",
  "त": "t",
  "थ": "th",
  "द": "d",
  "ध": "dh",
  "न": "n",
  "प": "p",
  "फ": "ph",
  "ब": "b",
  "भ": "bh",
  "म": "m",
  "य": "y",
  "र": "r",
  "ल": "l",
  "ळ": "l",
  "व": "v",
  "श": "sh",
  "ष": "sh",
  "स": "s",
  "ह": "h",
  "क़": "q",
  "ख़": "kh",
  "ग़": "gh",
  "ज़": "z",
  "ड़": "r",
  "ढ़": "rh",
  "फ़": "f",
  "य़": "y"
};

const DEVANAGARI_NUKTA = "\u093C";
const DEVANAGARI_VIRAMA = "\u094D";
const DEVANAGARI_ANUSVARA = "\u0902";
const DEVANAGARI_CHANDRABINDU = "\u0901";
const DEVANAGARI_VISARGA = "\u0903";

export function transliterateDevanagariToLatin(input: string): string {
  const text = input.normalize("NFC");
  if (!containsDevanagari(text)) {
    return text;
  }

  let output = "";
  const len = text.length;

  const isWordEnd = (idx: number): boolean => {
    if (idx >= len) return true;
    return !/[\u0900-\u097F]/.test(text[idx]);
  };

  for (let i = 0; i < len; i++) {
    const ch = text[i];
    const next = text[i + 1];
    const isNukta = next === DEVANAGARI_NUKTA;
    const combo = isNukta ? ch + next : ch;

    const consonant = DEVANAGARI_CONSONANTS[combo] ?? DEVANAGARI_CONSONANTS[ch];
    if (consonant) {
      if (isNukta) i++;
      const after = text[i + 1];
      if (after === DEVANAGARI_VIRAMA) {
        output += consonant;
        i++;
      } else if (after && DEVANAGARI_MATRAS[after]) {
        output += consonant + DEVANAGARI_MATRAS[after];
        i++;
      } else if (isWordEnd(i + 1)) {
        output += consonant;
      } else if (after === DEVANAGARI_ANUSVARA || after === DEVANAGARI_CHANDRABINDU) {
        output += consonant + "an";
        i++;
      } else {
        output += consonant + "a";
      }
      continue;
    }

    if (DEVANAGARI_INDEPENDENT_VOWELS[ch]) {
      output += DEVANAGARI_INDEPENDENT_VOWELS[ch];
      continue;
    }
    if (DEVANAGARI_MATRAS[ch]) {
      output += DEVANAGARI_MATRAS[ch];
      continue;
    }
    if (ch === DEVANAGARI_ANUSVARA || ch === DEVANAGARI_CHANDRABINDU) {
      const following = text[i + 1];
      output += following && "पफबभम".includes(following) ? "m" : "n";
      continue;
    }
    if (ch === DEVANAGARI_VISARGA) {
      output += "h";
      continue;
    }
    if (ch === DEVANAGARI_VIRAMA || ch === DEVANAGARI_NUKTA) {
      continue;
    }
    output += DEVANAGARI_DIGITS[ch] ?? ch;
  }

  return output.replace(/\s+/g, " ").trim();
}

function normalizeName(value: string): string {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toPhoneticKey(text: string): string {
  return normalizeName(transliterateDevanagariToLatin(text))
    .replace(/aa/g, "a")
    .replace(/ee|ii|ea/g, "i")
    .replace(/oo|uu/g, "u")
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/sh/g, "s")
    .replace(/chh/g, "ch")
    .replace(/ksh|x/g, "ks")
    .replace(/q/g, "k")
    .replace(/c(?=[ei])/g, "s")
    .replace(/c/g, "k")
    .replace(/([a-z])\1+/g, "$1")
    .trim();
}

function toConsonantSkeleton(text: string): string {
  return toPhoneticKey(text).replace(/[aeiou\s]/g, "");
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function computePairSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;

  if (b.includes(a) || a.includes(b)) {
    const shorter = Math.min(a.length, b.length);
    const longer = Math.max(a.length, b.length);
    if (shorter >= 3) {
      return Math.max(0.84, shorter / longer);
    }
  }

  const aTokens = a.split(" ");
  const bTokens = b.split(" ");
  const shared = aTokens.filter((token) =>
    bTokens.some((other) => other === token || (token.length >= 3 && other.startsWith(token)))
  ).length;
  const tokenScore = shared / Math.max(aTokens.length, bTokens.length);

  const dist = levenshteinDistance(a, b);
  const maxLen = Math.max(a.length, b.length);
  const editScore = maxLen > 0 ? 1 - dist / maxLen : 0;

  return Math.max(editScore, tokenScore * 0.9);
}

export function computeNameSimilarity(candidateName: string, customerName: string): number {
  const directA = normalizeName(candidateName);
  const directB = normalizeName(customerName);
  if (!directA || !directB) return 0;
  if (directA === directB) return 1;

  let best = computePairSimilarity(directA, directB);

  const latinA = normalizeName(transliterateDevanagariToLatin(candidateName));
  const latinB = normalizeName(transliterateDevanagariToLatin(customerName));
  if (latinA !== directA || latinB !== directB) {
    best = Math.max(best, computePairSimilarity(latinA, latinB));
  }

  const phoneticA = toPhoneticKey(candidateName);
  const phoneticB = toPhoneticKey(customerName);
  best = Math.max(best, computePairSimilarity(phoneticA, phoneticB));

  const consA = toConsonantSkeleton(candidateName);
  const consB = toConsonantSkeleton(customerName);
  // Only apply consonant-skeleton fallback for longer multi-syllable names (prevents Suresh <-> Saurabh / Sudesh)
  if (consA.length >= 5 && consB.length >= 5 && consA[0] === consB[0]) {
    const consDist = levenshteinDistance(consA, consB);
    const consScore = 1 - consDist / Math.max(consA.length, consB.length);
    if (consScore >= 0.85) {
      best = Math.max(best, consScore * 0.92);
    }
  }

  return best;
}

function checkRateSanity(mulya: number, liters?: number): { needsReview: boolean; reviewReason?: string } {
  if (typeof liters !== "number" || !Number.isFinite(liters) || liters <= 0.2) {
    return { needsReview: false };
  }
  const rate = mulya / liters;
  if (rate < MIN_REASONABLE_RATE_PER_LITER || rate > MAX_REASONABLE_RATE_PER_LITER) {
    return {
      needsReview: true,
      reviewReason: `Check value (${mulya} ÷ ${liters}L = ₹${Math.round(rate)}/L)`
    };
  }
  return { needsReview: false };
}

const MATCH_THRESHOLD = 0.85;
const AUTO_SELECT_THRESHOLD = 0.88;

export function matchExtractedEntriesToRows(
  entries: ExtractedRegisterEntry[],
  rows: SheetRow[],
  targetDayIndex: number,
  targetShift: OcrTargetShift
): { matched: OcrMatchedItem[]; unmatched: OcrUnmatchedLine[] } {
  const candidateRows = rows.filter((row) => {
    if (!row.customerName.trim()) return false;
    if (targetShift === "All") return true;
    return row.shift.trim().toUpperCase() === targetShift;
  });

  const matchedBySerial = new Map<number, OcrMatchedItem>();
  const unmatchedByKey = new Map<string, OcrUnmatchedLine>();

  entries.forEach((entry, index) => {
    const amount = Number(entry.mulya);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const rounded = Math.round(amount * 100) / 100;
    const liters = typeof entry.liters === "number" && Number.isFinite(entry.liters) ? entry.liters : undefined;
    const sanity = checkRateSanity(rounded, liters);

    let bestRow: SheetRow | null = null;
    let bestScore = 0;

    const hindiTranslit = entry.nameHindi ? transliterateDevanagariToLatin(entry.nameHindi) : "";

    for (const row of candidateRows) {
      const scoreFromHindi = hindiTranslit ? computeNameSimilarity(hindiTranslit, row.customerName) : 0;
      const scoreFromEnglish = entry.nameEnglish ? computeNameSimilarity(entry.nameEnglish, row.customerName) : 0;
      const score =
        hindiTranslit && entry.nameEnglish
          ? Math.min(Math.max(scoreFromHindi, scoreFromEnglish), (scoreFromHindi + scoreFromEnglish) / 2 + 0.1)
          : Math.max(scoreFromHindi, scoreFromEnglish);
      if (score > bestScore) {
        bestScore = score;
        bestRow = row;
      }
    }

    const ocrName = (entry.nameHindi || entry.nameEnglish || "").trim();
    const ocrLatinName = (hindiTranslit || entry.nameEnglish || "").trim();
    const rawLine = `${ocrName} → ${rounded}`;

    if (bestRow && bestScore >= MATCH_THRESHOLD) {
      const existing = matchedBySerial.get(bestRow.serialNumber);
      const isSamePerson =
        Boolean(existing) &&
        (normalizeName(existing!.ocrName) === normalizeName(ocrName) ||
          computeNameSimilarity(existing!.ocrName, ocrName) >= 0.94);

      if (existing && isSamePerson) {
        existing.parts.push(rounded);
        existing.suggestedValue = Math.round((existing.suggestedValue + rounded) * 100) / 100;
        existing.rawLine = `${existing.ocrName} → ${existing.parts.join(" + ")} = ${existing.suggestedValue}`;
        if (sanity.needsReview) {
          existing.needsReview = true;
          existing.reviewReason = sanity.reviewReason;
        }
      } else if (existing) {
        const key = toPhoneticKey(ocrLatinName || ocrName) || `u-${index}`;
        const existingUnmatched = unmatchedByKey.get(key);
        if (existingUnmatched) {
          existingUnmatched.parts.push(rounded);
          existingUnmatched.suggestedValue = Math.round((existingUnmatched.suggestedValue + rounded) * 100) / 100;
          existingUnmatched.rawLine = `${existingUnmatched.ocrName} → ${existingUnmatched.parts.join(" + ")} = ${existingUnmatched.suggestedValue}`;
          if (sanity.needsReview) {
            existingUnmatched.needsReview = true;
            existingUnmatched.reviewReason = sanity.reviewReason;
          }
        } else {
          unmatchedByKey.set(key, {
            id: `u-${index}`,
            rawLine,
            ocrName,
            ocrLatinName: ocrLatinName || undefined,
            suggestedValue: rounded,
            parts: [rounded],
            needsReview: sanity.needsReview,
            reviewReason: sanity.reviewReason,
            assignedRowSerialNumber: ""
          });
        }
      } else {
        matchedBySerial.set(bestRow.serialNumber, {
          id: `m-${index}-${bestRow.serialNumber}`,
          rowSerialNumber: bestRow.serialNumber,
          customerName: bestRow.customerName,
          shift: bestRow.shift || "—",
          currentValue: bestRow.days[targetDayIndex] ?? 0,
          suggestedValue: rounded,
          parts: [rounded],
          matchScore: Math.round(bestScore * 100),
          rawLine,
          ocrName,
          ocrLatinName: ocrLatinName || undefined,
          needsReview: sanity.needsReview,
          reviewReason: sanity.reviewReason,
          selected: bestScore >= AUTO_SELECT_THRESHOLD
        });
      }
    } else {
      const key = toPhoneticKey(ocrLatinName || ocrName) || `u-${index}`;
      const existing = unmatchedByKey.get(key);
      if (existing) {
        existing.parts.push(rounded);
        existing.suggestedValue = Math.round((existing.suggestedValue + rounded) * 100) / 100;
        existing.rawLine = `${existing.ocrName} → ${existing.parts.join(" + ")} = ${existing.suggestedValue}`;
        if (sanity.needsReview) {
          existing.needsReview = true;
          existing.reviewReason = sanity.reviewReason;
        }
      } else {
        unmatchedByKey.set(key, {
          id: `u-${index}`,
          rawLine,
          ocrName,
          ocrLatinName: ocrLatinName || undefined,
          suggestedValue: rounded,
          parts: [rounded],
          needsReview: sanity.needsReview,
          reviewReason: sanity.reviewReason,
          assignedRowSerialNumber: ""
        });
      }
    }
  });

  return {
    matched: Array.from(matchedBySerial.values()),
    unmatched: Array.from(unmatchedByKey.values())
  };
}

type GeminiRegisterPayload = {
  date?: string;
  dayNumber?: number;
  shiftText?: string;
  shift?: string;
  entries?: ExtractedRegisterEntry[];
};

function resolveDetectedShift(payload: GeminiRegisterPayload): "M" | "E" | undefined {
  const rawShiftText = (payload.shiftText || "").normalize("NFC").trim().toLowerCase();
  if (rawShiftText) {
    if (
      rawShiftText.includes("सुब") ||
      rawShiftText.includes("सबे") ||
      rawShiftText.includes("प्रा") ||
      rawShiftText.includes("sub") ||
      rawShiftText.includes("morn")
    ) {
      return "M";
    }
    if (
      rawShiftText.includes("शाम") ||
      rawShiftText.includes("सांय") ||
      rawShiftText.includes("साय") ||
      rawShiftText.includes("sham") ||
      rawShiftText.includes("even")
    ) {
      return "E";
    }
  }
  return payload.shift === "M" ? "M" : payload.shift === "E" ? "E" : undefined;
}

type CropRegion = { x: number; y: number; w: number; h: number };

function cropBitmapToBase64(
  bitmap: ImageBitmap,
  region: CropRegion,
  maxDim: number
): { base64: string; mimeType: string } {
  const sx = Math.max(0, Math.round(bitmap.width * region.x));
  const sy = Math.max(0, Math.round(bitmap.height * region.y));
  const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(bitmap.width * region.w)));
  const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(bitmap.height * region.h)));

  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize image canvas.");
  }

  // Keep RGB color intact so blue pen ink stays clearly distinguishable from black printed grid lines
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.94);
  return {
    base64: dataUrl.split(",")[1] || "",
    mimeType: "image/jpeg"
  };
}

async function callResetServerScan(
  serverUrl: string,
  base64: string,
  mimeType: string,
  mode: ScanCropMode,
  side?: "left" | "right"
): Promise<GeminiRegisterPayload> {
  const cleanUrl = serverUrl.replace(/\/+$/, "");
  const response = await fetch(`${cleanUrl}/api/scan-milk-sheet`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64: base64,
      mimeType,
      mode,
      side
    })
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body?.error || `Server scan failed (${response.status}).`);
  }

  return (await response.json()) as GeminiRegisterPayload;
}

export async function scanMilkSheetPhoto(
  file: File,
  rows: SheetRow[],
  targetDayIndex: number,
  targetShift: OcrTargetShift,
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrScanResult> {
  onProgress?.({ status: "Splitting register into header, left & right tables…", progress: 0.12 });

  const serverUrl = (import.meta.env.VITE_RESET_SERVER_URL as string | undefined)?.trim();
  if (!serverUrl) {
    throw new Error("MISSING_SCAN_SERVER_URL");
  }

  const engine = "gemini-server" as const;

  let headerCrop: { base64: string; mimeType: string };
  let leftCrop: { base64: string; mimeType: string };
  let rightCrop: { base64: string; mimeType: string };

  if (typeof document !== "undefined" && typeof createImageBitmap !== "undefined") {
    const bitmap = await createImageBitmap(file);
    try {
      // Generous overlap so top/bottom/border rows are never clipped
      headerCrop = cropBitmapToBase64(bitmap, { x: 0.35, y: 0.0, w: 0.65, h: 0.14 }, 1400);
      leftCrop = cropBitmapToBase64(bitmap, { x: 0.0, y: 0.06, w: 0.53, h: 0.84 }, 2000);
      rightCrop = cropBitmapToBase64(bitmap, { x: 0.47, y: 0.06, w: 0.53, h: 0.84 }, 2000);
    } finally {
      bitmap.close();
    }
  } else {
    throw new Error("Browser image processing is unavailable.");
  }

  onProgress?.({ status: "Reading header, left & right tables via Render…", progress: 0.4 });

  const [headerResult, leftResult, rightResult] = await Promise.all([
    callResetServerScan(serverUrl, headerCrop.base64, headerCrop.mimeType, "header"),
    callResetServerScan(serverUrl, leftCrop.base64, leftCrop.mimeType, "table", "left"),
    callResetServerScan(serverUrl, rightCrop.base64, rightCrop.mimeType, "table", "right")
  ]);

  onProgress?.({ status: "Matching customers & verifying ₹/L rates…", progress: 0.88 });

  const leftEntries: ExtractedRegisterEntry[] = (Array.isArray(leftResult.entries) ? leftResult.entries : []).map(
    (entry) => ({ ...entry, side: "left" })
  );
  const rightEntries: ExtractedRegisterEntry[] = (Array.isArray(rightResult.entries) ? rightResult.entries : []).map(
    (entry) => ({ ...entry, side: "right" })
  );
  const entries = [...leftEntries, ...rightEntries];

  const detectedShift = resolveDetectedShift(headerResult);
  const detectedDayNumber =
    typeof headerResult.dayNumber === "number" && headerResult.dayNumber >= 1 && headerResult.dayNumber <= 31
      ? headerResult.dayNumber
      : undefined;

  // Always match against the shift detected in the register header ("सुबह" -> M, "शाम" -> E),
  // falling back to the user's selected shift if the header didn't specify one.
  const effectiveShift: OcrTargetShift = detectedShift ?? targetShift;
  const { matched, unmatched } = matchExtractedEntriesToRows(
    entries,
    rows,
    targetDayIndex,
    effectiveShift
  );

  const rawText = [
    headerResult.date ? `दिनांक: ${headerResult.date}` : "",
    headerResult.shiftText
      ? `समय: ${headerResult.shiftText}${detectedShift ? ` (${detectedShift})` : ""}`
      : detectedShift
      ? `समय: ${detectedShift === "M" ? "सुबह (M)" : "शाम (E)"}`
      : "",
    ...entries.map((e) => {
      const literPart = typeof e.liters === "number" && e.liters > 0 ? ` [${e.liters}L]` : "";
      return `${e.side ? `[${e.side}] ` : ""}${e.nameHindi} (${e.nameEnglish})${literPart} — मूल्य: ${e.mulya}`;
    })
  ]
    .filter(Boolean)
    .join("\n");

  onProgress?.({ status: "Done", progress: 1 });

  return {
    rawText,
    detectedDate: headerResult.date,
    detectedDayNumber,
    detectedShift,
    entries,
    matched,
    unmatched,
    engine
  };
}
