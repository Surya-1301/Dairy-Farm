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
  selected: boolean;
};

export type OcrUnmatchedLine = {
  id: string;
  rawLine: string;
  ocrName: string;
  ocrLatinName?: string;
  suggestedValue: number;
  parts: number[];
  assignedRowSerialNumber: number | "";
};

export type OcrScanResult = {
  rawText: string;
  detectedDate?: string;
  detectedDayNumber?: number;
  detectedShift?: "M" | "E";
  matched: OcrMatchedItem[];
  unmatched: OcrUnmatchedLine[];
  engine: "gemini-server" | "gemini-client";
};

const GEMINI_MODEL = "gemini-2.5-flash";

function getConfiguredGeminiApiKey(): string {
  return (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() ?? "";
}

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

    let bestRow: SheetRow | null = null;
    let bestScore = 0;

    const hindiTranslit = entry.nameHindi ? transliterateDevanagariToLatin(entry.nameHindi) : "";

    for (const row of candidateRows) {
      // Score against both Hindi transliteration and Gemini's English transliteration
      const scoreFromHindi = hindiTranslit ? computeNameSimilarity(hindiTranslit, row.customerName) : 0;
      const scoreFromEnglish = entry.nameEnglish ? computeNameSimilarity(entry.nameEnglish, row.customerName) : 0;
      // Prefer the stricter score when both exist so a guessed Gemini name cannot override a different Hindi name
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
    const ocrLatinName = (
      hindiTranslit || entry.nameEnglish || ""
    ).trim();
    const rawLine = `${ocrName} → ${rounded}`;

    if (bestRow && bestScore >= MATCH_THRESHOLD) {
      const existing = matchedBySerial.get(bestRow.serialNumber);
      // Only sum when the OCR Hindi name is the EXACT same person (e.g. सुनीतापाल + सुनीतापाल),
      // never merge 1-letter-different names (e.g. सुरेश vs सुदेश, रमेश vs राजेश) into one cell.
      const isSamePerson =
        Boolean(existing) &&
        (normalizeName(existing!.ocrName) === normalizeName(ocrName) ||
          computeNameSimilarity(existing!.ocrName, ocrName) >= 0.94);

      if (existing && isSamePerson) {
        existing.parts.push(rounded);
        existing.suggestedValue = Math.round((existing.suggestedValue + rounded) * 100) / 100;
        existing.rawLine = `${existing.ocrName} → ${existing.parts.join(" + ")} = ${existing.suggestedValue}`;
      } else if (existing) {
        // Different person matched same row — put in unmatched so user can review manually
        const key = toPhoneticKey(ocrLatinName || ocrName) || `u-${index}`;
        const existingUnmatched = unmatchedByKey.get(key);
        if (existingUnmatched) {
          existingUnmatched.parts.push(rounded);
          existingUnmatched.suggestedValue = Math.round((existingUnmatched.suggestedValue + rounded) * 100) / 100;
          existingUnmatched.rawLine = `${existingUnmatched.ocrName} → ${existingUnmatched.parts.join(" + ")} = ${existingUnmatched.suggestedValue}`;
        } else {
          unmatchedByKey.set(key, {
            id: `u-${index}`,
            rawLine,
            ocrName,
            ocrLatinName: ocrLatinName || undefined,
            suggestedValue: rounded,
            parts: [rounded],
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
          selected: bestScore >= AUTO_SELECT_THRESHOLD
        });
      }
    } else {
      const key = toPhoneticKey(entry.nameEnglish || entry.nameHindi || "") || `u-${index}`;
      const existing = unmatchedByKey.get(key);
      if (existing) {
        existing.parts.push(rounded);
        existing.suggestedValue = Math.round((existing.suggestedValue + rounded) * 100) / 100;
        existing.rawLine = `${existing.ocrName} → ${existing.parts.join(" + ")} = ${existing.suggestedValue}`;
      } else {
        unmatchedByKey.set(key, {
          id: `u-${index}`,
          rawLine,
          ocrName,
          ocrLatinName: ocrLatinName || undefined,
          suggestedValue: rounded,
          parts: [rounded],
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

function buildRegisterPrompt(): string {
  return `You are reading a handwritten Hindi dairy milk purchase register ("दुग्ध खरीद रजिस्टर").
This page has TWO side-by-side tables (left table and right table). Each table has columns:
- क्रम सं० (serial number)
- कोड सं० (code number)
- सदस्य का नाम (customer name, written in Hindi)
- मात्रा लीटर मे (quantity in liters) — IGNORE
- FAT % — IGNORE
- SNF % — IGNORE
- मूल्य (price / amount in rupees) — EXTRACT THIS

Read EVERY filled customer row in BOTH the left table AND the right table, top to bottom.
For each row, copy the EXACT Hindi spelling in nameHindi, and provide a LITERAL English transliteration in nameEnglish.
Do NOT guess or substitute different names (for example: "सुरेश" -> "Suresh", "सौरभ" -> "Saurabh", "सुदेश" -> "Sudesh", "सुनीतापाल" -> "Sunita Pal").

Also read the top header:
- दिनांक (date, e.g. "11/12/26") -> extract dayNumber as integer (e.g. 11)
- समय (shift): "सुबह" -> "M", "शाम" or "सांय" -> "E"

Do NOT merge duplicate customer rows — list every row separately (if a name appears twice with two different मूल्य values, output two entries).
Ignore summary/total boxes at the bottom ("संघ से प्राप्त दूध", "समिति द्वारा भेजा गया दूध") and any scribbled vertical numbers between the two tables.
Return ONLY valid JSON matching the schema.`;
}

const GEMINI_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    date: { type: "STRING", description: "Date written after दिनांक, e.g. 11/12/26" },
    dayNumber: { type: "INTEGER", description: "Day of month as integer (1-31)" },
    shift: { type: "STRING", enum: ["M", "E"], description: "M for सुबह, E for शाम" },
    entries: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          nameHindi: { type: "STRING", description: "Exact Hindi name from सदस्य का नाम column" },
          nameEnglish: { type: "STRING", description: "Transliterated English name (matching known names if applicable)" },
          mulya: { type: "NUMBER", description: "Numeric मूल्य (price/amount) from the मूल्य column" },
          side: { type: "STRING", enum: ["left", "right"] }
        },
        required: ["nameHindi", "nameEnglish", "mulya"]
      }
    }
  },
  required: ["entries"]
};

type GeminiRegisterPayload = {
  date?: string;
  dayNumber?: number;
  shift?: string;
  entries?: ExtractedRegisterEntry[];
};

async function fileToResizedBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  // Resize huge photos down to max 1800px wide for fast upload while preserving handwriting clarity
  if (typeof document !== "undefined" && typeof createImageBitmap !== "undefined") {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1800;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, width, height);
        bitmap.close();
        const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
        return {
          base64: dataUrl.split(",")[1] || "",
          mimeType: "image/jpeg"
        };
      }
      bitmap.close();
    } catch {
      // Fallback to raw file below
    }
  }

  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve({
        base64: result.split(",")[1] || "",
        mimeType: file.type || "image/jpeg"
      });
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

async function callGeminiDirect(
  apiKey: string,
  base64: string,
  mimeType: string
): Promise<GeminiRegisterPayload> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: buildRegisterPrompt() },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: GEMINI_RESPONSE_SCHEMA
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    let detail = errText.slice(0, 220);
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error?.message) {
        detail = parsed.error.message;
      }
    } catch {
      // Keep raw snippet
    }
    throw new Error(`Gemini error (${response.status}): ${detail}`);
  }

  const data = await response.json();
  const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJson) {
    throw new Error("Gemini returned an empty response for this image.");
  }

  return JSON.parse(rawJson) as GeminiRegisterPayload;
}

async function callResetServerScan(
  serverUrl: string,
  base64: string,
  mimeType: string,
  customerNames: string[]
): Promise<GeminiRegisterPayload> {
  const cleanUrl = serverUrl.replace(/\/+$/, "");
  const response = await fetch(`${cleanUrl}/api/scan-milk-sheet`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64: base64,
      mimeType,
      customerNames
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
  onProgress?.({ status: "Preparing register photo…", progress: 0.15 });
  const { base64, mimeType } = await fileToResizedBase64(file);

  const customerNames = rows.map((row) => row.customerName.trim()).filter(Boolean);
  const directKey = getConfiguredGeminiApiKey();
  const serverUrl = (import.meta.env.VITE_RESET_SERVER_URL as string | undefined)?.trim();

  let payload: GeminiRegisterPayload;
  let engine: "gemini-server" | "gemini-client";

  if (directKey) {
    onProgress?.({ status: "Reading Hindi names & मूल्य with Gemini Vision…", progress: 0.45 });
    payload = await callGeminiDirect(directKey, base64, mimeType);
    engine = "gemini-client";
  } else if (serverUrl) {
    onProgress?.({ status: "Reading Hindi names & मूल्य via server…", progress: 0.45 });
    payload = await callResetServerScan(serverUrl, base64, mimeType, customerNames);
    engine = "gemini-server";
  } else {
    throw new Error("MISSING_GEMINI_API_KEY");
  }

  onProgress?.({ status: "Matching customers to sheet…", progress: 0.85 });

  const entries = Array.isArray(payload.entries) ? payload.entries : [];
  const detectedShift =
    payload.shift === "M" ? "M" : payload.shift === "E" ? "E" : undefined;
  const detectedDayNumber =
    typeof payload.dayNumber === "number" && payload.dayNumber >= 1 && payload.dayNumber <= 31
      ? payload.dayNumber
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
    payload.date ? `दिनांक: ${payload.date}` : "",
    detectedShift ? `समय: ${detectedShift === "M" ? "सुबह (M)" : "शाम (E)"}` : "",
    ...entries.map(
      (e) =>
        `${e.side ? `[${e.side}] ` : ""}${e.nameHindi} (${e.nameEnglish}) — मूल्य: ${e.mulya}`
    )
  ]
    .filter(Boolean)
    .join("\n");

  onProgress?.({ status: "Done", progress: 1 });

  return {
    rawText,
    detectedDate: payload.date,
    detectedDayNumber,
    detectedShift,
    matched,
    unmatched,
    engine
  };
}
