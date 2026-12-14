import * as XLSX from "xlsx";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runCoqlAll } from "@/lib/zoho/coql";
import { andAll, orAll } from "@/lib/zoho/coqlHelpers";
import { monthRangeFor } from "@/lib/zoho/dateRanges";
import { fetchArrivalsForMonth, fetchCoordinationsForMonth } from "@/lib/zoho/queries";
import {
  classifyChannel,
  classifyDivisionFromType,
  isMailingSource,
  isWhiteHair,
  type Channel,
} from "@/lib/zoho/transform";

// YMAX PRO WHITE breakdown: how much of the month's WHITE money came through
// the ymax lead funnel (paid / organic / mailing) vs. ספה ושדרוגים.
//
// Rapid's daily DynamicReport has CellPhone on every line. Each WHITE buyer
// is matched by phone to a Zoho lead closed in the same month with type
// ymax; the buyer's whole WHITE amount takes that lead's channel. Unmatched
// buyers are 'spa'. Validated 2026-11-19 on 01-18/11: 47 buyers, ₪233,818 =
// 24 paid ₪162,950 + 2 organic ₪21,000 + 21 unmatched ₪49,868 -- the Zoho
// deal amounts of the matched buyers (₪207,310) cover their WHITE money, i.e.
// the funnel revenue already includes it. Matching is by exact phone only,
// so a lead saved in Zoho under another number shows up as 'spa'.
export const WHITE_CATEGORY = "YMAX PRO WHITE";

export type WhiteChannel = Channel | "spa";
export const WHITE_CHANNELS: WhiteChannel[] = ["paid", "organic", "mailing", "spa"];
export type WhiteBreakdownRow = { channel: WhiteChannel; customers: number; amount: number };

function normalizePhone(raw: unknown): string {
  let p = String(raw ?? "").replace(/\D/g, "");
  if (p.startsWith("972")) p = "0" + p.slice(3);
  return p;
}

// WHITE amount per buyer phone for the report's month (same month rule as
// parseRapidDynamicSalesReport: the latest DocDate month in the file).
export function parseWhiteBuyers(buffer: Buffer): { month: string; buyers: Map<string, number> } | null {
  const wb = XLSX.read(buffer, { type: "buffer" });
  const ws = wb.Sheets["Export"];
  if (!ws) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as unknown[][];
  const header = rows[0] as string[];
  const [dateCol, categoryCol, totalCol, phoneCol] = ["DocDate", "ItemCategoryName", "TotalWithVat", "CellPhone"].map(
    (n) => header.indexOf(n)
  );
  if ([dateCol, categoryCol, totalCol, phoneCol].includes(-1)) return null;

  const dated = rows.slice(1).flatMap((r) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(r[dateCol]));
    return m ? [{ r, month: `${m[3]}-${m[2]}-01` }] : [];
  });
  if (dated.length === 0) return null;
  const month = dated.reduce((a, x) => (x.month > a ? x.month : a), dated[0].month);

  const buyers = new Map<string, number>();
  for (const { r, month: m } of dated) {
    if (m !== month || String(r[categoryCol]) !== WHITE_CATEGORY) continue;
    const phone = normalizePhone(r[phoneCol]);
    buyers.set(phone, (buyers.get(phone) ?? 0) + (Number(r[totalCol]) || 0));
  }
  return { month, buyers };
}

type ClosedLead = { id: string; Phone?: string; Mobile?: string; Lead_Source?: string; type?: string };

// Every ymax lead closed this month whose Phone/Mobile is a WHITE buyer's,
// grouped by phone (a buyer can have duplicate lead records).
async function fetchYmaxClosingsByPhone(month: string, phones: string[]): Promise<Map<string, ClosedLead[]>> {
  const range = monthRangeFor(month.slice(0, 7));
  const out = new Map<string, ClosedLead[]>();
  // COQL `in` takes at most 50 values per list.
  for (let i = 0; i < phones.length; i += 50) {
    const list = phones
      .slice(i, i + 50)
      .map((p) => `'${p}'`)
      .join(",");
    const query = `select id, Phone, Mobile, Lead_Source, type from Leads where ${andAll([
      `Lead_Status = '1נסגרה עסקה'`,
      `field_16 >= '${range.monthStartDateStr}'`,
      `field_16 <= '${range.yesterdayDateStr}'`,
      orAll([`Phone in (${list})`, `Mobile in (${list})`]),
    ])}`;
    const rows = (await runCoqlAll(query)) as ClosedLead[];
    for (const row of rows) {
      if (classifyDivisionFromType(row.type) !== "ymax") continue;
      for (const p of new Set([normalizePhone(row.Phone), normalizePhone(row.Mobile)])) {
        if (!p) continue;
        const list = out.get(p) ?? [];
        if (!list.some((l) => l.id === row.id)) list.push(row);
        out.set(p, list);
      }
    }
  }
  return out;
}

type WhiteMatch = {
  rows: WhiteBreakdownRow[];
  // Lead ids of the closed ymax leads matched to a WHITE buyer, per channel.
  leadIds: Map<WhiteChannel, Set<string>>;
};

export async function computeWhiteBreakdown(month: string, buyers: Map<string, number>): Promise<WhiteMatch> {
  const phones = [...buyers.keys()].filter((p) => p.length >= 9);
  const closings = phones.length ? await fetchYmaxClosingsByPhone(month, phones) : new Map<string, ClosedLead[]>();
  const acc = new Map<WhiteChannel, WhiteBreakdownRow>(
    WHITE_CHANNELS.map((c) => [c, { channel: c, customers: 0, amount: 0 }])
  );
  const leadIds = new Map<WhiteChannel, Set<string>>(WHITE_CHANNELS.map((c) => [c, new Set<string>()]));
  for (const [phone, amount] of buyers) {
    const leads = closings.get(phone) ?? [];
    const channel: WhiteChannel = leads.length ? classifyChannel(leads[0].Lead_Source) : "spa";
    const row = acc.get(channel)!;
    row.customers++;
    row.amount += amount;
    for (const l of leads) leadIds.get(channel)!.add(l.id);
  }
  return { rows: [...acc.values()], leadIds };
}

// White-hair funnel on the YMAX card (paid + organic only -- Meital
// 2026-12-14). A lead is "white hair" if it is the closed ymax lead of a
// WHITE buyer in Rapid (phone match, above) OR the coordinator marked
// "שיער לבן" in field36 -- the mark alone missed most WHITE deals (5 of 47
// in Dec-26), the purchase alone can't see who came and didn't buy.
//   coordinations / arrivals: same Zoho date rules as the main funnel
//   closings: WHITE buyers matched to a paid/organic lead closed this month
//   revenue: their WHITE money in Rapid (same figure as the WHITE tile)
// Stored in zoho_metrics under white_rapid_* names, which the Zoho sync
// never writes, so the nightly sync doesn't overwrite them.
export const WHITE_FUNNEL_METRICS = [
  "white_rapid_coordinations",
  "white_rapid_arrivals",
  "white_rapid_closings",
  "white_rapid_revenue",
] as const;

async function computeWhiteFunnel(month: string, match: WhiteMatch) {
  const range = monthRangeFor(month.slice(0, 7));
  const buyerIds = new Set([...match.leadIds.get("paid")!, ...match.leadIds.get("organic")!]);
  const isWhite = (r: { id: string; type?: string; Lead_Source?: string; field36?: string[] | string | null }) =>
    classifyDivisionFromType(r.type) === "ymax" &&
    !isMailingSource(r.Lead_Source) &&
    (buyerIds.has(r.id) || isWhiteHair(r.field36));
  const [coordinations, arrivals] = await Promise.all([
    fetchCoordinationsForMonth(range),
    fetchArrivalsForMonth(range),
  ]);
  const paidOrganic = match.rows.filter((r) => r.channel === "paid" || r.channel === "organic");
  return {
    white_rapid_coordinations: coordinations.filter(isWhite).length,
    white_rapid_arrivals: arrivals.filter(isWhite).length,
    white_rapid_closings: paidOrganic.reduce((s, r) => s + r.customers, 0),
    white_rapid_revenue: paidOrganic.reduce((s, r) => s + r.amount, 0),
  };
}

// Called after the main sales import; any error here is reported but must
// not fail that import.
export async function applyWhiteBreakdown(supabase: SupabaseClient, buffer: Buffer) {
  const parsed = parseWhiteBuyers(buffer);
  if (!parsed) return null;
  const match = await computeWhiteBreakdown(parsed.month, parsed.buyers);
  const rows = match.rows;

  // Upsert, not delete+insert: all four channels are always written, so this
  // fully replaces the month without a window where the table is empty (the
  // YMAX card hid the WHITE tile during/after a failed delete+insert).
  const { error } = await supabase.from("rapid_white_breakdown").upsert(
    rows.map((r) => ({
      month: parsed.month,
      channel: r.channel,
      customers: r.customers,
      amount: r.amount,
      synced_at: new Date().toISOString(),
    })),
    { onConflict: "month,channel" }
  );
  if (error) throw new Error(`Failed to upsert rapid_white_breakdown: ${error.message}`);

  const funnel = await computeWhiteFunnel(parsed.month, match);
  const range = monthRangeFor(parsed.month.slice(0, 7));
  const { error: funnelError } = await supabase.from("zoho_metrics").upsert(
    Object.entries(funnel).map(([metric, value]) => ({
      month: parsed.month,
      division: "ymax",
      metric,
      value,
      as_of: range.yesterdayDateStr,
      synced_at: new Date().toISOString(),
    })),
    { onConflict: "month,division,metric" }
  );
  if (funnelError) throw new Error(`Failed to upsert white funnel metrics: ${funnelError.message}`);
  return { month: parsed.month, rows, funnel };
}
