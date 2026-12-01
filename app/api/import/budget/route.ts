import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { parseDailyBudgetSheet, fetchLegacyFallbackBudget, type BudgetRow } from "@/lib/imports/budgetSheet";

// Backs both the "עדכון תקציב שנוצל" manual button (POST, no auth -- same as
// the other DataOpsBar buttons) and the daily Vercel cron (GET, CRON_SECRET
// like /api/sync/zoho). Meital's tracker is a single continuously-updated
// Google Sheet tab ("מעקב יומי"), fetched by CSV export -- no OAuth needed
// since it's shared "anyone with the link can view".
export const maxDuration = 30;

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// The "as of" moment to read a month's numbers at: now for the current month,
// the month's last day for a past month (so the parser reads that month's
// divider block and its final filled day, and the legacy fallback opens that
// month's tab). Lets the dashboard button refresh whichever month is being
// viewed -- confirmed need 2026-12-01: on the 1st, November's final day (30/11)
// only lands in the tracker after the month has rolled over, so a
// current-month-only import never wrote November's closing number.
function asOfForMonth(month: string | undefined, now: Date): Date {
  if (!month || month === monthKey(now)) return now;
  const m = MONTH_PATTERN.exec(month);
  if (!m) throw new Error(`חודש לא תקין: ${month}`);
  const lastDay = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0, 23, 59, 59));
  if (lastDay.getTime() > now.getTime()) throw new Error(`אי אפשר לעדכן תקציב לחודש עתידי (${month})`);
  return lastDay;
}

async function fetchAndParseBudgetSheet(sheetId: string, gid: string, now: Date) {
  const csvUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
  const res = await fetch(csvUrl, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch budget sheet: HTTP ${res.status}`);
  const csvText = await res.text();
  return parseDailyBudgetSheet(csvText, now);
}

async function runBudgetImport(requestedMonth?: string) {
  const sheetId = process.env.BUDGET_SHEET_ID;
  const gid = process.env.BUDGET_SHEET_GID;
  if (!sheetId || !gid) {
    throw new Error("BUDGET_SHEET_ID / BUDGET_SHEET_GID לא מוגדרים בסביבה");
  }

  const now = asOfForMonth(requestedMonth, new Date());
  // Google's CSV export occasionally comes back truncated mid-row (confirmed
  // 2026-09-17: one cron run silently froze 4 of 5 divisions at yesterday's
  // value because their columns fell past where the response cut off) --
  // parseDailyBudgetSheet throws when it detects that, so retry once before
  // giving up rather than skipping the day's update entirely.
  let rows: BudgetRow[];
  try {
    rows = await fetchAndParseBudgetSheet(sheetId, gid, now);
  } catch {
    rows = await fetchAndParseBudgetSheet(sheetId, gid, now);
  }

  // The מעקב יומי tracker's own upstream automation has stalled for days at
  // a time (confirmed 2026-10-13: 4-day gap, parseDailyBudgetSheet correctly
  // carried forward the last known value, but that's stale, not wrong on its
  // own). Meital's fallback: the legacy per-month workbook's "ניצול תקציב"
  // column is kept up by a separate process and doesn't share this failure
  // mode. Since budget only accumulates through the month, taking the max of
  // the two per division self-heals once the tracker catches back up, and
  // never regresses a division below whichever source is further along.
  const legacySheetId = process.env.LEGACY_BUDGET_SHEET_ID;
  if (legacySheetId) {
    try {
      const fallback = await fetchLegacyFallbackBudget(legacySheetId, now);
      rows = rows.map((r) => ({
        ...r,
        budgetActual: Math.max(r.budgetActual, fallback[r.division] ?? 0),
      }));
    } catch {
      // Fallback is best-effort -- a hiccup fetching/parsing it shouldn't
      // block today's update from the primary source.
    }
  }

  const month = `${monthKey(now)}-01`;

  const supabase = createServiceClient();
  // updated_at only defaults to now() on INSERT -- an upsert that hits an
  // existing row (re-running this daily, for the same month) is an UPDATE,
  // which Postgres leaves the default alone for, so it must be set
  // explicitly here or the "last updated" badge freezes at whenever the row
  // was first created (confirmed real bug 2026-08-23: budget kept
  // refreshing but the shown date never moved).
  const nowIso = new Date().toISOString();
  const { error } = await supabase.from("manual_entries").upsert(
    rows.map((r) => ({
      kind: "rapid_actual" as const,
      month,
      division: r.division,
      metric: "budget_funded",
      value: r.budgetActual,
      updated_at: nowIso,
    })),
    { onConflict: "kind,month,division,metric" }
  );
  if (error) throw new Error(`Failed to upsert budget_funded: ${error.message}`);

  return { month, divisionsUpdated: rows.length, rows };
}

export async function POST(request: Request) {
  try {
    const month = new URL(request.url).searchParams.get("month") ?? undefined;
    const result = await runBudgetImport(month);
    return NextResponse.json({ status: "ok", ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runBudgetImport();
    // First days of a month: the previous month's last day(s) only get filled
    // in the tracker after the rollover, so close out that month too.
    const today = new Date();
    let previousMonth: Awaited<ReturnType<typeof runBudgetImport>> | null = null;
    if (today.getUTCDate() <= 3) {
      const prev = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
      previousMonth = await runBudgetImport(monthKey(prev));
    }
    return NextResponse.json({ status: "ok", ...result, previousMonth });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ status: "error", error: message }, { status: 500 });
  }
}
