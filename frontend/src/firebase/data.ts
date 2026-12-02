import { deleteDoc, doc, getDoc, getDocFromServer, getDocs, setDoc, collection, onSnapshot } from "firebase/firestore";
import { db } from "./config";

export type Customer = {
  serialNumber: number;
  name: string;
  mobile: string;
  address: string;
  shift: string;
  createdAt: string;
};

export type SheetRow = {
  serialNumber: number;
  customerName: string;
  shift: string;
  days: number[];
};

export type SheetState = {
  dayCount: number;
  rows: SheetRow[];
  startDay?: number;
  updatedAt?: string;
};

export type SheetHistoryEntry = SheetState & {
  id: string;
  savedAt: string;
  name?: string;
  archived?: boolean;
};

const INITIAL_ROWS = 50;
const INITIAL_DAYS = 15;

const CUSTOMER_LISTS_COLLECTION = "customerLists";
const SHEET_STATES_COLLECTION = "sheetStates";
const SHEET_HISTORIES_COLLECTION = "sheetHistories";

export function normalizeEmail(rawValue: string) {
  return rawValue.trim().toLowerCase();
}

function createEmptyRow(serialNumber: number, dayCount: number): SheetRow {
  return {
    serialNumber,
    customerName: "",
    shift: "",
    days: Array.from({ length: dayCount }, () => 0)
  };
}

export function createInitialSheet(startDay = 1): SheetState {
  const dayCount = startDay === 16 ? 16 : 15;
  return {
    dayCount,
    startDay,
    rows: Array.from({ length: INITIAL_ROWS }, (_, index) => createEmptyRow(index + 1, dayCount))
  };
}

function normalizeRows(rows: SheetRow[], dayCount: number): SheetRow[] {
  return rows.map((row, index) => ({
    serialNumber: index + 1,
    customerName: row.customerName ?? "",
    shift: row.shift ?? "",
    days: Array.from({ length: dayCount }, (_, dayIndex) => row.days?.[dayIndex] ?? 0)
  }));
}

function normalizeSheetState(sheet: SheetState): SheetState {
  const startDay = sheet.startDay === 16 ? 16 : 1;
  const dayCount = typeof sheet.dayCount === "number" && sheet.dayCount > 0 ? sheet.dayCount : (startDay === 16 ? 16 : 15);
  return {
    dayCount,
    startDay,
    rows: normalizeRows(sheet.rows, dayCount)
  };
}

function cloneSheetState(sheet: SheetState): SheetState {
  return {
    dayCount: sheet.dayCount,
    startDay: sheet.startDay === 16 ? 16 : 1,
    rows: sheet.rows.map((row) => ({
      ...row,
      days: [...row.days]
    }))
  };
}

function trimSheetToUsedRange(sheet: SheetState): SheetState {
  let lastUsedRow = -1;

  sheet.rows.forEach((row, rowIndex) => {
    const rowHasData = row.customerName.trim() !== "" || row.shift.trim() !== "" || row.days.some((value) => value !== 0);
    if (rowHasData) {
      lastUsedRow = rowIndex;
    }
  });

  const startDay = sheet.startDay === 16 ? 16 : 1;
  const dayCount = typeof sheet.dayCount === "number" && sheet.dayCount > 0 ? sheet.dayCount : (startDay === 16 ? 16 : 15);
  const rows = sheet.rows
    .slice(0, Math.max(1, lastUsedRow + 1))
    .map((row, index) => ({
      ...row,
      serialNumber: index + 1,
      days: Array.from({ length: dayCount }, (_, dayIndex) => row.days[dayIndex] ?? 0)
    }));

  return { dayCount, startDay, rows };
}

function normalizeCustomers(customers: Customer[]): Customer[] {
  return customers.map((customer, index) => ({
    serialNumber: index + 1,
    name: customer.name ?? "",
    mobile: customer.mobile ?? "",
    address: customer.address ?? "",
    shift: customer.shift ?? "",
    createdAt: customer.createdAt ?? new Date().toISOString()
  }));
}

export async function getCustomersByEmail(email: string, forceServer = false): Promise<Customer[]> {
  if (!db) {
    return [];
  }

  const ref = doc(db, CUSTOMER_LISTS_COLLECTION, normalizeEmail(email));
  const snapshot = await (forceServer ? getDocFromServer(ref) : getDoc(ref));
  if (!snapshot.exists()) {
    return [];
  }

  const data = snapshot.data() as { customers?: Customer[] };
  return normalizeCustomers(data.customers ?? []);
}

export async function saveCustomersByEmail(email: string, customers: Customer[]): Promise<Customer[]> {
  if (!db) {
    return normalizeCustomers(customers);
  }

  const normalizedCustomers = normalizeCustomers(customers);
  await setDoc(
    doc(db, CUSTOMER_LISTS_COLLECTION, normalizeEmail(email)),
    { customers: normalizedCustomers, updatedAt: new Date().toISOString() },
    { merge: true }
  );

  return normalizedCustomers;
}

export async function getSheetByEmail(email: string, forceServer = false): Promise<SheetState> {
  if (!db) {
    return createInitialSheet();
  }

  const ref = doc(db, SHEET_STATES_COLLECTION, normalizeEmail(email));
  const snapshot = await (forceServer ? getDocFromServer(ref) : getDoc(ref));
  if (!snapshot.exists()) {
    return createInitialSheet();
  }

  const data = snapshot.data() as Partial<SheetState> & { updatedAt?: string };
  const startDay = data.startDay === 16 ? 16 : 1;
  const rawDayCount = typeof data.dayCount === "number" && data.dayCount > 0 ? data.dayCount : (startDay === 16 ? 16 : 15);
  const dayCount = rawDayCount;
  const rows = Array.isArray(data.rows) && data.rows.length > 0 ? normalizeRows(data.rows, dayCount) : createInitialSheet(startDay).rows;

  return { dayCount, startDay, rows, updatedAt: data.updatedAt };
}

export function subscribeSheetByEmail(email: string, callback: (sheet: SheetState) => void): () => void {
  if (!db) return () => {};

  const docRef = doc(db, SHEET_STATES_COLLECTION, normalizeEmail(email));
  return onSnapshot(docRef, (snapshot) => {
    if (!snapshot.exists() || snapshot.metadata.hasPendingWrites) return;

    const data = snapshot.data() as Partial<SheetState>;
    const startDay = data.startDay === 16 ? 16 : 1;
    const rawDayCount = typeof data.dayCount === "number" && data.dayCount > 0 ? data.dayCount : (startDay === 16 ? 16 : 15);
    const dayCount = rawDayCount;
    const rows = Array.isArray(data.rows) && data.rows.length > 0 ? normalizeRows(data.rows, dayCount) : createInitialSheet(startDay).rows;
    callback({ dayCount, startDay, rows });
  });
}

export async function saveSheetByEmail(email: string, sheet: SheetState): Promise<SheetState> {
  if (!db) {
    return normalizeSheetState(sheet);
  }

  const normalized = normalizeSheetState(sheet);

  await setDoc(
    doc(db, SHEET_STATES_COLLECTION, normalizeEmail(email)),
    { ...normalized, updatedAt: new Date().toISOString() },
    { merge: true }
  );

  return normalized;
}

export async function getHistoryByEmail(email: string, forceServer = false): Promise<SheetHistoryEntry[]> {
  if (!db) {
    return [];
  }

  const ref = doc(db, SHEET_HISTORIES_COLLECTION, normalizeEmail(email));
  const snapshot = await (forceServer ? getDocFromServer(ref) : getDoc(ref));
  if (!snapshot.exists()) {
    return [];
  }

  const data = snapshot.data() as { entries?: SheetHistoryEntry[] };
  return Array.isArray(data.entries) ? data.entries : [];
}

export async function saveHistoryByEmail(email: string, entries: SheetHistoryEntry[]): Promise<SheetHistoryEntry[]> {
  if (!db) {
    return entries;
  }

  await setDoc(
    doc(db, SHEET_HISTORIES_COLLECTION, normalizeEmail(email)),
    { entries, updatedAt: new Date().toISOString() },
    { merge: true }
  );

  return entries;
}

export function subscribeHistoryByEmail(email: string, callback: (entries: SheetHistoryEntry[]) => void): () => void {
  if (!db) return () => {};

  const docRef = doc(db, SHEET_HISTORIES_COLLECTION, normalizeEmail(email));
  return onSnapshot(docRef, (snapshot) => {
    if (snapshot.metadata.hasPendingWrites) return;

    if (!snapshot.exists()) {
      callback([]);
      return;
    }

    const data = snapshot.data() as { entries?: SheetHistoryEntry[] };
    callback(Array.isArray(data.entries) ? data.entries : []);
  });
}

export async function saveSheetSnapshotByEmail(email: string, sheet: SheetState, name?: string): Promise<SheetHistoryEntry> {
  const history = await getHistoryByEmail(email);
  const archivedSheet = cloneSheetState(normalizeSheetState(sheet));
  const trimmedName = name?.trim();
  const entry: SheetHistoryEntry = {
    ...archivedSheet,
    id: `history-${Date.now()}`,
    savedAt: new Date().toISOString(),
    archived: true,
    ...(trimmedName ? { name: trimmedName } : {})
  };

  await saveHistoryByEmail(email, [entry, ...history]);
  return entry;
}

export async function archiveSheetByEmail(email: string, sheet: SheetState, name?: string): Promise<SheetState> {
  const history = await getHistoryByEmail(email);
  const normalizedSheet = normalizeSheetState(sheet);
  const archivedSheet = trimSheetToUsedRange(normalizedSheet);
  const trimmedName = name?.trim();
  const entry: SheetHistoryEntry = {
    ...archivedSheet,
    id: `history-${Date.now()}`,
    savedAt: new Date().toISOString(),
    archived: true,
    ...(trimmedName ? { name: trimmedName } : {})
  };

  await saveHistoryByEmail(email, [entry, ...history]);
  const currentStartDay = normalizedSheet.startDay === 16 ? 16 : 1;
  const nextStartDay = currentStartDay === 1 ? 16 : 1;
  const nextDayCount = nextStartDay === 16 ? 16 : 15;
  const nextSheet: SheetState = {
    dayCount: nextDayCount,
    startDay: nextStartDay,
    rows: normalizedSheet.rows.map((row, index) => ({
      ...row,
      serialNumber: index + 1,
      days: Array.from({ length: nextDayCount }, () => 0)
    }))
  };

  return saveSheetByEmail(email, nextSheet);
}

export async function saveSheetToHistoryByEmail(email: string, sheet: SheetState, name?: string): Promise<SheetHistoryEntry> {
  const history = await getHistoryByEmail(email);
  const savedSheet = cloneSheetState(normalizeSheetState(sheet));
  const trimmedName = name?.trim();
  const entry: SheetHistoryEntry = {
    ...savedSheet,
    id: `history-${Date.now()}`,
    savedAt: new Date().toISOString(),
    archived: false,
    ...(trimmedName ? { name: trimmedName } : {})
  };

  await saveHistoryByEmail(email, [entry, ...history]);
  return entry;
}

export async function deleteUserDataByEmail(email: string): Promise<void> {
  const normalizedEmail = normalizeEmail(email);

  if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
    const layoutPrefix = `dairy-farm-sheet-layout:${normalizedEmail}:`;
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(layoutPrefix)) {
        window.localStorage.removeItem(key);
      }
    }
  }

  if (!db) {
    return;
  }

  await Promise.all([
    deleteDoc(doc(db, CUSTOMER_LISTS_COLLECTION, normalizedEmail)),
    deleteDoc(doc(db, SHEET_STATES_COLLECTION, normalizedEmail)),
    deleteDoc(doc(db, SHEET_HISTORIES_COLLECTION, normalizedEmail)),
    deleteDoc(doc(db, PASSWORD_RESETS_COLLECTION, normalizedEmail)).catch(() => {})
  ]);
}

export async function getAllSheets(): Promise<Array<{ email: string; sheet: SheetState }>> {
  if (!db) {
    return [];
  }

  const snapshot = await getDocs(collection(db, SHEET_STATES_COLLECTION));
  return snapshot.docs.map((item) => {
    const data = item.data() as Partial<SheetState>;
    const startDay = data.startDay === 16 ? 16 : 1;
    const dayCount = typeof data.dayCount === "number" && data.dayCount > 0 ? data.dayCount : (startDay === 16 ? 16 : 15);
    const rows = Array.isArray(data.rows) && data.rows.length > 0 ? normalizeRows(data.rows, dayCount) : createInitialSheet(startDay).rows;

    return {
      email: item.id,
      sheet: { dayCount, startDay, rows }
    };
  });
}

const GRIEVANCES_COLLECTION = "grievances";

export async function logGrievanceSubmission(args: {
  category: string;
  name: string;
  email: string;
  details: string;
  acknowledgementDays: number;
  resolutionDays: number;
}): Promise<string | null> {
  if (!db) return null;
  const now = Date.now();
  const id = `grv_${now}_${Math.random().toString(36).slice(2, 8)}`;
  await setDoc(doc(db, GRIEVANCES_COLLECTION, id), {
    id,
    category: args.category,
    name: args.name.trim(),
    email: normalizeEmail(args.email),
    details: args.details.trim(),
    status: "submitted",
    consentAcceptedAt: new Date(now).toISOString(),
    createdAt: new Date(now).toISOString(),
    acknowledgementDueAt: new Date(now + args.acknowledgementDays * 86_400_000).toISOString(),
    resolutionDueAt: new Date(now + args.resolutionDays * 86_400_000).toISOString()
  });
  return id;
}

const PASSWORD_RESETS_COLLECTION = "passwordResets";
