import type { SheetHistoryEntry } from "../firebase/data";

export function getSheetDayRange(entry: SheetHistoryEntry): { startDay: number; dayCount: number } {
  // Older snapshots can have a title that disagrees with their saved period.
  // Support both "Day 16 - Day 30" and dated titles such as "16 Nov - 30 Nov".
  const month = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const match = entry.name?.match(new RegExp(
    `\\b(?:day\\s*)?(1|16)(?:\\s+${month}\\.?(?:\\s+\\d{4})?)?\\s*(?:[-–—]|to)\\s*(?:day\\s*)?(15|30|31)\\b`,
    "i"
  ));
  if (match) {
    const startDay = Number(match[1]);
    const endDay = Number(match[2]);
    if ((startDay === 1 && endDay === 15) || (startDay === 16 && endDay >= 30)) {
      return { startDay, dayCount: endDay - startDay + 1 };
    }
  }

  return { startDay: entry.startDay === 16 ? 16 : 1, dayCount: entry.dayCount };
}

export function getDisplayedDays(days: number[], dayCount: number): number[] {
  return Array.from({ length: dayCount }, (_, index) => days[index] ?? 0);
}

