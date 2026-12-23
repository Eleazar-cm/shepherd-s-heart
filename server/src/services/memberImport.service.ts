import { Member, CHURCH_FAMILIES, MEMBER_STATUSES, type AGE_GROUPS } from "../models/Member.js";

export type AgeGroup = (typeof AGE_GROUPS)[number];
export type ImportSkip = { row: number; name: string; reason: string };
export type ImportResult = { inserted: number; skipped: ImportSkip[] };

const FAMILY_VALUES = CHURCH_FAMILIES;
const STATUS_VALUES = MEMBER_STATUSES;
const ROLE_VALUES = [
  "Member", "Pastor", "Elder", "Deacon", "Family Head", "Aux Secretary",
  "Finance", "Choir Lead", "Usher Lead", "Media Lead", "Youth Lead",
] as const;
const MARITAL_VALUES = ["Single", "Married", "Divorced", "Widowed"] as const;

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function toText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function matchOption(value: string, options: readonly string[]): string | null {
  const needle = value.trim().toLowerCase();
  if (!needle) return null;
  return options.find((o) => o.toLowerCase() === needle) ?? null;
}

function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 80000) return null;
  const ms = Math.round((serial - 25569) * 86400000);
  const dt = new Date(ms);
  if (Number.isNaN(dt.getTime())) return null;
  dt.setUTCHours(0, 0, 0, 0);
  return dt;
}

/**
 * Read a date of birth from a spreadsheet cell. Accepts ISO dates, day/month/year
 * dates, dates with a month name (e.g. "9th February 1990"), and Excel serial
 * numbers. Returns null when there is no usable year (e.g. "9th February").
 */
export function parseDateOfBirth(value: unknown, today = new Date()): Date | null {
  let y: number;
  let m: number;
  let d: number;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    y = value.getUTCFullYear();
    m = value.getUTCMonth() + 1;
    d = value.getUTCDate();
  } else if (typeof value === "number") {
    return excelSerialToDate(value);
  } else if (typeof value === "string") {
    const s = value.trim();
    if (!s) return null;

    if (/^\d+(\.\d+)?$/.test(s)) {
      const n = Number(s);
      return n >= 1 && n <= 80000 ? excelSerialToDate(n) : null;
    }

    const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/);
    if (iso) {
      y = Number(iso[1]);
      m = Number(iso[2]);
      d = Number(iso[3]);
    } else {
      const numeric = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
      if (numeric) {
        const a = Number(numeric[1]);
        const b = Number(numeric[2]);
        y = Number(numeric[3]);
        if (y < 100) y += y > 30 ? 1900 : 2000;
        // Day-first when the date is ambiguous (common outside the US).
        if (a > 12) {
          d = a;
          m = b;
        } else if (b > 12) {
          m = a;
          d = b;
        } else {
          d = a;
          m = b;
        }
      } else {
        const cleaned = s.replace(/(\d)(st|nd|rd|th)\b/gi, "$1").replace(/,/g, " ");
        const words = cleaned.split(/\s+/).filter(Boolean);
        const monthWord = words.find((w) => MONTHS[w.toLowerCase()] !== undefined);
        const nums = words.filter((w) => /^\d+$/.test(w)).map(Number);
        if (monthWord && nums.length >= 2) {
          m = MONTHS[monthWord.toLowerCase()];
          const yearNum = nums.find((n) => n > 31);
          const dayNum = nums.find((n) => n <= 31);
          if (yearNum === undefined || dayNum === undefined) return null;
          y = yearNum < 100 ? (yearNum > 30 ? 1900 + yearNum : 2000 + yearNum) : yearNum;
          d = dayNum;
        } else {
          if (!/\b\d{4}\b/.test(cleaned)) return null;
          const t = Date.parse(cleaned);
          if (Number.isNaN(t)) return null;
          const dt = new Date(t);
          y = dt.getUTCFullYear();
          m = dt.getUTCMonth() + 1;
          d = dt.getUTCDate();
        }
      }
    }
  } else {
    return null;
  }

  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1900 || y > today.getUTCFullYear()) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (dt.getTime() > today.getTime()) return null;
  return dt;
}

/** Adults are 30 and older. Missing date of birth goes to youth (same rule as the first import). */
export function ageGroupFor(dob: Date | null, today = new Date()): AgeGroup {
  if (!dob) return "youth";
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const m = today.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) age--;
  return age >= 30 ? "adult" : "youth";
}

export type NormalizedMember = {
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  email: string | null;
  family: (typeof FAMILY_VALUES)[number] | null;
  status: (typeof STATUS_VALUES)[number];
  gender: string | null;
  maritalStatus: string | null;
  dateOfBirth: Date | null;
  occupation: string | null;
  address: string | null;
  photoUrl: null;
  churchRole: string;
  ageGroup: AgeGroup | null;
};

/**
 * Turn one uploaded row into a valid member record. Missing optional details fall
 * back to safe defaults: last name "Unknown", family SHALOM, status Active,
 * church role Member, and age group from the date of birth. Returns a reason
 * string when the row cannot be imported.
 */
export function normalizeImportRow(
  raw: Record<string, unknown>,
  today = new Date(),
): { member: NormalizedMember } | { reason: string } {
  const firstName = toText(raw.firstName);
  if (!firstName) return { reason: "First name is missing" };
  const lastName = toText(raw.lastName) || "Unknown";

  const role = matchOption(toText(raw.churchRole), ROLE_VALUES) ?? "Member";
  const isPastor = role === "Pastor";

  const phoneRaw = toText(raw.phoneNumber).replace(/\.0+$/, "");
  const phoneNumber = phoneRaw ? phoneRaw.replace(/\s+/g, " ") : null;

  const emailRaw = toText(raw.email).toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : null;

  const matchedFamily = matchOption(toText(raw.family), FAMILY_VALUES) as NormalizedMember["family"];
  const family = isPastor ? matchedFamily : (matchedFamily ?? "SHALOM");

  const status = (matchOption(toText(raw.status), STATUS_VALUES) ?? "Active") as NormalizedMember["status"];
  const genderRaw = toText(raw.gender);
  const gender = matchOption(genderRaw, ["Male", "Female"]) ?? (genderRaw || null);
  const maritalStatus = matchOption(toText(raw.maritalStatus), MARITAL_VALUES) ?? (toText(raw.maritalStatus) || null);
  const dateOfBirth = parseDateOfBirth(raw.dateOfBirth, today);

  let ageGroup: AgeGroup | null;
  if (isPastor) {
    ageGroup = null;
  } else {
    const explicit = toText(raw.ageGroup).toLowerCase();
    ageGroup = explicit === "adult" || explicit === "youth" ? explicit : ageGroupFor(dateOfBirth, today);
  }

  const member: NormalizedMember = {
    firstName,
    lastName,
    phoneNumber,
    email,
    family,
    status,
    gender,
    maritalStatus,
    dateOfBirth,
    occupation: toText(raw.occupation) || null,
    address: toText(raw.address) || null,
    photoUrl: null,
    churchRole: role,
    ageGroup,
  };
  return { member };
}

const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const digitsOnly = (s: string | null) => (s ?? "").replace(/\D/g, "");
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const nameDobKey = (firstName: string, lastName: string, dob: Date | null) =>
  `${normName(firstName)}|${normName(lastName)}|${isoDay(dob)}`;

/**
 * Import member rows. A row is skipped when a member with the same first name,
 * last name and date of birth already exists (or the same phone number), or
 * when the same person appears twice in the uploaded file.
 */
export async function importMembers(
  rawRows: unknown[],
  today = new Date(),
): Promise<ImportResult> {
  const existing = await Member.find(
    {},
    { firstName: 1, lastName: 1, dateOfBirth: 1, phoneNumber: 1 },
  ).lean();

  const nameDobKeys = new Set<string>();
  const phoneKeys = new Set<string>();
  for (const m of existing) {
    nameDobKeys.add(nameDobKey(m.firstName, m.lastName, m.dateOfBirth ?? null));
    const phone = digitsOnly(m.phoneNumber);
    if (phone) phoneKeys.add(phone);
  }

  const skipped: ImportSkip[] = [];
  let inserted = 0;

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 1;
    const raw = rawRows[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      skipped.push({ row: rowNumber, name: "", reason: "Row is not valid" });
      continue;
    }

    const normalized = normalizeImportRow(raw as Record<string, unknown>, today);
    if ("reason" in normalized) {
      const name = `${toText((raw as Record<string, unknown>).firstName)} ${toText((raw as Record<string, unknown>).lastName)}`.trim();
      skipped.push({ row: rowNumber, name, reason: normalized.reason });
      continue;
    }

    const m = normalized.member;
    const displayName = `${m.firstName} ${m.lastName}`;
    const key = nameDobKey(m.firstName, m.lastName, m.dateOfBirth);
    const phone = digitsOnly(m.phoneNumber);
    if (nameDobKeys.has(key) || (phone && phoneKeys.has(phone))) {
      skipped.push({ row: rowNumber, name: displayName, reason: "Already in the system" });
      continue;
    }

    try {
      await Member.create(m);
      inserted++;
      nameDobKeys.add(key);
      if (phone) phoneKeys.add(phone);
    } catch {
      skipped.push({ row: rowNumber, name: displayName, reason: "Could not save this row" });
    }
  }

  return { inserted, skipped };
}
