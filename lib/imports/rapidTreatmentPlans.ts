import * as XLSX from "xlsx";
import type { SupabaseClient } from "@supabase/supabase-js";

// Rapid's full "תוכניות טיפול" report (all planners, with "סוג התוכנית") --
// the money source for the branch and consultant tabs (Meital 2026-12-14:
// "את כל הכסף בסניפים ויועצות צריך לקחת מתוך הדוח תוכניות טיפול").
//
// Money = תקבולים (what was actually received), not סך הכל לאחר הנחה --
// Ortal's note on her consultant report, and the same rule as the
// company-wide ירוקים import (lib/imports/rapidReferrals.ts).
// ירוקים = plans planned by the referrals coordinators (ספיר שושן, אריאל...),
// credited to the consultant in "צוות מכירות".
// Every row in the file counts, like the ירוקים import: the report's own
// date range is the period, a row created last month but closed now is part
// of it.

export type TreatmentPlanDomain = "ymax" | "tech" | "body" | "doctor" | "other";

export const REFERRAL_PLANNERS = ["ספיר שושן", "אריאל"];

export function isReferralPlanner(plannedBy: string | null | undefined): boolean {
  const p = (plannedBy ?? "").trim();
  return REFERRAL_PLANNERS.some((name) => p === name || p.startsWith(name + " ") || p.startsWith(name));
}

// "סוג התוכנית" -> the domains of Ortal's reports (ymax / טכנולוגי+אקנה /
// הסרת שיער גוף / דוקטור=הזרקות).
export function planTypeToDomain(planType: string | null | undefined): TreatmentPlanDomain {
  const t = (planType ?? "").trim();
  if (/ymax/i.test(t)) return "ymax";
  if (t.includes("הזרק")) return "doctor";
  if (t.includes("שיער גוף")) return "body";
  if (/y360/i.test(t) || t.includes("טכנולוג") || t.includes("אקנה")) return "tech";
  return "other";
}

export type TreatmentPlanRow = {
  created_date: string | null;
  client: string | null;
  plan_name: string | null;
  closed: boolean;
  planned_by: string | null;
  sales_team: string | null;
  total: number;
  receipts: number;
  plan_type: string | null;
  domain: TreatmentPlanDomain;
  is_referral: boolean;
};

function isTruthy(v: unknown): boolean {
  return v === true || v === "True" || v === "TRUE" || v === 1 || v === "כן";
}

function toDateStr(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}` : null;
  }
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v ?? "").trim());
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

const text = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
};

export function parseTreatmentPlansReport(buffer: Buffer): { rows: TreatmentPlanRow[]; skippedNotClosed: number } {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const ws = wb.Sheets["Export"] ?? wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as unknown[][];
  const header = (raw[0] ?? []).map((h) => String(h).trim());
  const col = (name: string) => header.indexOf(name);
  const c = {
    created: col("תאריך יצירה"),
    client: col("שם לקוח"),
    plan: col("שם התוכנית"),
    closed: col("סגורה"),
    planner: col("תוכננה על ידי"),
    team: col("צוות מכירות"),
    total: col("סך הכל לאחר הנחה"),
    receipts: col("תקבולים"),
    type: col("סוג התוכנית"),
  };
  const missing = Object.entries(c)
    .filter(([, i]) => i === -1)
    .map(([k]) => k);
  if (missing.length) {
    throw new Error(
      `זה לא דוח תוכניות הטיפול המלא — חסרות עמודות (${missing.join(", ")}). צריך את הדוח עם "סוג התוכנית" ו"צוות מכירות".`
    );
  }

  const rows: TreatmentPlanRow[] = [];
  let skippedNotClosed = 0;
  for (const r of raw.slice(1)) {
    if (!r.length || r.every((v) => v === "")) continue;
    if (!isTruthy(r[c.closed])) {
      skippedNotClosed++;
      continue;
    }
    const planType = text(r[c.type]);
    const plannedBy = text(r[c.planner]);
    rows.push({
      created_date: toDateStr(r[c.created]),
      client: text(r[c.client]),
      plan_name: text(r[c.plan]),
      closed: true,
      planned_by: plannedBy,
      sales_team: text(r[c.team]),
      total: Number(r[c.total]) || 0,
      receipts: Number(r[c.receipts]) || 0,
      plan_type: planType,
      domain: planTypeToDomain(planType),
      is_referral: isReferralPlanner(plannedBy),
    });
  }
  return { rows, skippedNotClosed };
}

export async function applyTreatmentPlansImport(supabase: SupabaseClient, month: string, rows: TreatmentPlanRow[]) {
  // Insert the new snapshot first, then drop the older one -- no window where
  // the month is empty (the WHITE tile lesson, 2026-12-14).
  const syncedAt = new Date().toISOString();
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => ({ ...r, month, synced_at: syncedAt }));
    const { error } = await supabase.from("rapid_treatment_plans").insert(chunk);
    if (error) throw new Error(`Failed to insert rapid_treatment_plans: ${error.message}`);
  }
  const { error: delError } = await supabase
    .from("rapid_treatment_plans")
    .delete()
    .eq("month", month)
    .neq("synced_at", syncedAt);
  if (delError) throw new Error(`Failed to clear old rapid_treatment_plans: ${delError.message}`);
  const receipts = rows.reduce((s, r) => s + r.receipts, 0);
  const referrals = rows.filter((r) => r.is_referral).reduce((s, r) => s + r.receipts, 0);
  return { month, rows: rows.length, receipts, referrals };
}
