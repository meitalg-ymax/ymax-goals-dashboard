import { TECH_TYPE_VALUES, MAILING_LEAD_FIELD90_EXCLUSIONS } from "./queries";
import type {
  LeadRow,
  InvalidLeadRow,
  ArrivalRow,
  CoordinationRow,
  ClosingRow,
  MailingLeadRow,
  BranchMeetingRow,
  BranchArrivalRow,
  BranchCoordinationRow,
  BranchClosingRow,
} from "./queries";

export type Division = "ymax" | "body" | "tech" | "doctor" | "mira_dry";
export const DIVISIONS: Division[] = ["ymax", "body", "tech", "doctor", "mira_dry"];

export type MetricRow = { division: Division; metric: string; value: number };
export type ReasonRow = { division: Division; reason: string; count: number };

// Leads are classified by Lead_Source TEXT (not `type`) -- confirmed rule:
// "רק לידים תספור לפי מקור ליד, והשאר לפי TYPE".
// ig_linktree override (confirmed 2026-08-11): a source containing
// "ig_linktree" is organic even if it also contains "marketism" -- check
// this BEFORE the general marketism check.
export function classifyPaidOrganic(source: string | undefined): "paid" | "organic" {
  const s = (source ?? "").toLowerCase();
  if (s.includes("ig_linktree")) return "organic";
  if (s.includes("marketism")) return "paid";
  return "organic";
}

// Division from Lead_Source text -- used only for the leads count itself.
// Many organic sources (WEBSITE, direct calls, etc.) don't name a division;
// those fold into the company-wide organic total but attribute to no
// specific division row (matches the "31 unclassified leads" note).
function divisionFromSourceText(source: string | undefined): Division | null {
  const s = (source ?? "").toLowerCase();
  if (s.includes("mira dry")) return "mira_dry";
  if (s.includes("ymax")) return "ymax";
  if (s.includes("doctor")) return "doctor";
  if (s.includes("tech")) return "tech";
  if (s.includes("body")) return "body";
  return null;
}

// Paid (marketism) campaigns are always named per-division in Lead_Source
// ("marketism ymax facebook", "marketism doctors facebook"), so source text
// is reliable there. Organic/direct sources (WEBSITE, "שיחה נכנסת - מנהל",
// Facebook, Instagram, referrals) are generic across the whole business and
// essentially NEVER name a division -- confirmed by checking real organic
// doctor/tech/body leads, none of which mention their division in the text.
// `type` is otherwise unreliable for division (mistagged records is exactly
// why leads use source text at all for the paid case), but for the organic
// case it's the only signal available, so it's used as a fallback whenever
// source text doesn't resolve a division.
export function classifyDivisionFromSource(source: string | undefined, type?: string): Division | null {
  const bySource = divisionFromSourceText(source);
  if (bySource) return bySource;
  // The "body tech" malformed type value maps to tech for every other metric
  // (arrivals/closings/revenue/invalid leads -- confirmed 2026-08-16), but NOT
  // as a leads-count fallback: reconciling against Meital's own tracking sheet
  // showed these generic-source (WEBSITE, "שיחה נכנסת") leads are excluded
  // from her leads total entirely, not attributed to tech. Only the type
  // fallback for THIS malformed value is skipped -- clean type values still
  // fall through to classifyDivisionFromType normally.
  if ((type ?? "").toLowerCase().trim() === "body tech") return null;
  return classifyDivisionFromType(type);
}

// Division from the `type` field -- used for every metric EXCEPT the leads
// count (invalid leads, arrivals, closings, revenue). tech is a rollup of
// several type values (TECH_TYPE_VALUES); mira dry is its own division, no
// longer folded into tech (confirmed 2026-08-11).
// Canonical form of a `type` value: lowercase, trimmed, hyphens/underscores/
// repeated spaces collapsed to one space. A new tech campaign started sending
// "anti-aging" (hyphen) on 2026-11-02 alongside the existing "anti aging" --
// without this the hyphen variant fell through to null and its תיאומים/
// הגעות/סגירות were silently dropped from tech (leads still counted, being
// classified by Lead_Source), and the TYPE breakdown showed two rows.
export function normalizeType(type: string | undefined): string {
  return (type ?? "").toLowerCase().replace(/[-_\s]+/g, " ").trim();
}

export function classifyDivisionFromType(type: string | undefined): Division | null {
  const t = normalizeType(type);
  if (t === "mira dry") return "mira_dry";
  if (TECH_TYPE_VALUES.includes(t)) return "tech";
  // "body tech" is a malformed picklist value that shows up in real Zoho data
  // (confirmed 2026-08-16, 20 leads since June) -- should be a single clean
  // value, but until it's fixed at the source, map it to tech so these leads
  // aren't silently dropped from every division's numbers.
  if (t === "body tech") return "tech";
  // Plain "tech" (the division name itself, not one of the TECH_TYPE_VALUES
  // treatment names) is also a real picklist value some leads carry --
  // confirmed 2026-08-23 by comparing the branch tab's total (which doesn't
  // depend on `type`) against the division-based קד"ב total: 3 leads with
  // type="tech" were silently dropped from every division metric everywhere,
  // only surfacing once there was an independent branch-only total to catch
  // the gap against.
  if (t === "tech") return "tech";
  if (t === "ymax") return "ymax";
  if (t === "body") return "body";
  if (t === "doctor") return "doctor";
  return null;
}

// Mailing-channel flag for arrivals/closings/revenue -- a DIFFERENT check
// than the leads paid/organic split (this one looks for "דיוור" in the
// source text, not "marketism"/"ig_linktree").
export function isMailingSource(source: string | undefined): boolean {
  return (source ?? "").includes("דיוור");
}

// Three-way channel for the branch tab's source filter -- the same split the
// division-level arrivals/closings use above: mailing first (Lead_Source
// contains "דיוור"), then paid/organic by classifyPaidOrganic for the rest.
export type Channel = "paid" | "organic" | "mailing";
export const CHANNELS: Channel[] = ["paid", "organic", "mailing"];

export function classifyChannel(source: string | undefined): Channel {
  if (isMailingSource(source)) return "mailing";
  return classifyPaidOrganic(source);
}

export function aggregateLeads(rows: LeadRow[]): MetricRow[] {
  const out: MetricRow[] = [];
  for (const division of DIVISIONS) {
    let paid = 0;
    let organic = 0;
    for (const row of rows) {
      if (classifyDivisionFromSource(row.Lead_Source, row.type) !== division) continue;
      if (classifyPaidOrganic(row.Lead_Source) === "paid") paid++;
      else organic++;
    }
    out.push({ division, metric: "leads_funded", value: paid });
    out.push({ division, metric: "leads_organic", value: organic });
  }
  return out;
}

export function aggregateInvalidLeads(rows: InvalidLeadRow[]): {
  metrics: MetricRow[];
  reasons: ReasonRow[];
} {
  const metrics: MetricRow[] = [];
  const reasonCounts = new Map<string, Map<string, number>>();

  for (const division of DIVISIONS) {
    const divisionRows = rows.filter((r) => classifyDivisionFromType(r.type) === division);
    metrics.push({ division, metric: "invalid_leads_funded", value: divisionRows.length });

    const reasonMap = new Map<string, number>();
    for (const row of divisionRows) {
      const reason = row.field90 ?? "";
      if (!reason) continue;
      reasonMap.set(reason, (reasonMap.get(reason) ?? 0) + 1);
    }
    reasonCounts.set(division, reasonMap);
  }

  const reasons: ReasonRow[] = [];
  for (const [division, reasonMap] of reasonCounts) {
    for (const [reason, count] of reasonMap) {
      reasons.push({ division: division as Division, reason, count });
    }
  }

  return { metrics, reasons };
}

// White hair (שיער לבן): the coordinator marks it in field36 ("סיבות אי
// התאמה לטיפול", multiselect) when scheduling -- so it exists only from the
// תיאומים stage on, never at the leads stage. Confirmed 2026-12-01 with
// Meital ("בודקים שם מהשלב של תיאומים"): Nov-26 had 71 of 832 ymax
// coordinations marked, 17 of them closed. Drives the YMAX card's
// שיער לבן / כללי split; כללי = total minus white.
export const WHITE_HAIR_REASON = "שיער לבן";
export function isWhiteHair(field36: string[] | string | null | undefined): boolean {
  if (!field36) return false;
  return Array.isArray(field36) ? field36.includes(WHITE_HAIR_REASON) : field36.includes(WHITE_HAIR_REASON);
}

export function aggregateArrivals(rows: ArrivalRow[]): MetricRow[] {
  const out: MetricRow[] = [];
  for (const division of DIVISIONS) {
    const divisionRows = rows.filter((r) => classifyDivisionFromType(r.type) === division);
    const mailing = divisionRows.filter((r) => isMailingSource(r.Lead_Source));
    const fundedOrganic = divisionRows.filter((r) => !isMailingSource(r.Lead_Source));
    // Split funded/organic within the funded+organic cohort -- same
    // classifyPaidOrganic rule used for leads, applied here to Lead_Source
    // on the arrival record itself (available on every row already).
    const funded = fundedOrganic.filter((r) => classifyPaidOrganic(r.Lead_Source) === "paid");
    const organic = fundedOrganic.filter((r) => classifyPaidOrganic(r.Lead_Source) === "organic");

    out.push({ division, metric: "arrivals_funded_organic", value: fundedOrganic.length });
    out.push({ division, metric: "arrivals_funded", value: funded.length });
    out.push({ division, metric: "arrivals_organic", value: organic.length });
    out.push({ division, metric: "arrivals_mailing", value: mailing.length });
    out.push({ division, metric: "arrivals_white", value: divisionRows.filter((r) => isWhiteHair(r.field36)).length });
    // Closings out of THIS month's arrivals (cohort): arrived this month and
    // the lead's status is closed. Unlike closings_* (field_16 in the month),
    // this leaves out deals closed now from an earlier month's arrival.
    const closed = (arr: ArrivalRow[]) => arr.filter((r) => r.Lead_Status === "1נסגרה עסקה").length;
    out.push({ division, metric: "closings_from_arrivals_funded_organic", value: closed(fundedOrganic) });
    out.push({ division, metric: "closings_from_arrivals_funded", value: closed(funded) });
    out.push({ division, metric: "closings_from_arrivals_organic", value: closed(organic) });
    out.push({ division, metric: "closings_from_arrivals_mailing", value: closed(mailing) });
  }
  return out;
}

// Meetings due (consultation time field13 from the 1st to yesterday, any
// status) -- the second תיאומים figure next to coordinations booked
// (field91). Same division/channel split as arrivals.
export function aggregateMeetingsDue(rows: ArrivalRow[]): MetricRow[] {
  const out: MetricRow[] = [];
  for (const division of DIVISIONS) {
    const divisionRows = rows.filter((r) => classifyDivisionFromType(r.type) === division);
    const mailing = divisionRows.filter((r) => isMailingSource(r.Lead_Source));
    const fundedOrganic = divisionRows.filter((r) => !isMailingSource(r.Lead_Source));
    out.push({ division, metric: "meetings_due_funded_organic", value: fundedOrganic.length });
    out.push({ division, metric: "meetings_due_funded", value: fundedOrganic.filter((r) => classifyPaidOrganic(r.Lead_Source) === "paid").length });
    out.push({ division, metric: "meetings_due_organic", value: fundedOrganic.filter((r) => classifyPaidOrganic(r.Lead_Source) === "organic").length });
    out.push({ division, metric: "meetings_due_mailing", value: mailing.length });
  }
  return out;
}

// תיאומים (coordinations/appointments set) -- same shape/classification as
// arrivals (division by `type`, funded/organic/mailing split by Lead_Source),
// just over a different row set: fetchCoordinationsForMonth has no
// Lead_Status filter, so this counts every appointment SET in the range, not
// just the ones that resulted in a completed meeting.
export function aggregateCoordinations(rows: CoordinationRow[]): MetricRow[] {
  const out: MetricRow[] = [];
  for (const division of DIVISIONS) {
    const divisionRows = rows.filter((r) => classifyDivisionFromType(r.type) === division);
    const mailing = divisionRows.filter((r) => isMailingSource(r.Lead_Source));
    const fundedOrganic = divisionRows.filter((r) => !isMailingSource(r.Lead_Source));
    const funded = fundedOrganic.filter((r) => classifyPaidOrganic(r.Lead_Source) === "paid");
    const organic = fundedOrganic.filter((r) => classifyPaidOrganic(r.Lead_Source) === "organic");

    out.push({ division, metric: "coordinations_funded_organic", value: fundedOrganic.length });
    out.push({ division, metric: "coordinations_funded", value: funded.length });
    out.push({ division, metric: "coordinations_organic", value: organic.length });
    out.push({ division, metric: "coordinations_mailing", value: mailing.length });
    out.push({ division, metric: "coordinations_white", value: divisionRows.filter((r) => isWhiteHair(r.field36)).length });
  }
  return out;
}

export function aggregateClosingsAndRevenue(rows: ClosingRow[]): MetricRow[] {
  const out: MetricRow[] = [];
  for (const division of DIVISIONS) {
    const divisionRows = rows.filter((r) => classifyDivisionFromType(r.type) === division);
    const mailingRows = divisionRows.filter((r) => isMailingSource(r.Lead_Source));
    const fundedOrganicRows = divisionRows.filter((r) => !isMailingSource(r.Lead_Source));
    const fundedRows = fundedOrganicRows.filter((r) => classifyPaidOrganic(r.Lead_Source) === "paid");
    const organicRows = fundedOrganicRows.filter((r) => classifyPaidOrganic(r.Lead_Source) === "organic");

    out.push({ division, metric: "closings_funded_organic", value: fundedOrganicRows.length });
    out.push({ division, metric: "closings_funded", value: fundedRows.length });
    out.push({ division, metric: "closings_organic", value: organicRows.length });
    out.push({ division, metric: "closings_mailing", value: mailingRows.length });

    const sum = (arr: ClosingRow[]) => arr.reduce((acc, r) => acc + (r.field1234567 ?? 0), 0);
    out.push({ division, metric: "revenue_funded_organic", value: sum(fundedOrganicRows) });
    out.push({ division, metric: "revenue_funded", value: sum(fundedRows) });
    out.push({ division, metric: "revenue_organic", value: sum(organicRows) });
    out.push({ division, metric: "revenue_mailing", value: sum(mailingRows) });
    const whiteRows = divisionRows.filter((r) => isWhiteHair(r.field36));
    out.push({ division, metric: "closings_white", value: whiteRows.length });
    out.push({ division, metric: "revenue_white", value: sum(whiteRows) });
  }
  return out;
}

// Branch (סניף) -- populated only once a lead reaches the meeting-scheduling
// stage in Zoho (field123456, confirmed with Meital 2026-08-23), so it's a
// dimension on the SAME lead records already used for arrivals/closings, not
// a separate data source there. Also appears as its own column in Rapid's
// SalesReport export (confirmed 2026-08-23), in a COMPLETELY different text
// format ("יפה מקסימוב ר\"ג" vs Zoho's "רמת-גן, קניון אילון, אבא הלל 301...")
// -- this matches by substring across BOTH formats rather than exact value,
// so it's robust to whichever source and variant a given record carries.
export type Branch = "ramat_gan" | "rishon" | "jerusalem" | "haifa";
export const BRANCHES: Branch[] = ["ramat_gan", "rishon", "jerusalem", "haifa"];

export function classifyBranch(fieldValue: string | undefined | null): Branch | null {
  const s = (fieldValue ?? "").trim();
  if (!s) return null;
  if (s.includes("חיפה")) return "haifa";
  if (s.includes("רמת") || s.includes('ר"ג') || s.includes("ר״ג")) return "ramat_gan";
  if (s.includes("ראשל") || s.includes("לישנסקי")) return "rishon";
  if (s.includes("ירושלים") || s.includes("כנפי נשרים")) return "jerusalem";
  return null;
}

export type BranchMetricRow = { branch: Branch; metric: string; value: number };

// "meetings" stands in for "leads" in the branch funnel -- see module note
// above, a raw lead never gets a branch until a meeting is scheduled for it.
export function aggregateBranchMeetings(rows: BranchMeetingRow[]): BranchMetricRow[] {
  return BRANCHES.map((branch) => ({
    branch,
    metric: "meetings",
    value: rows.filter((r) => classifyBranch(r.field123456) === branch).length,
  }));
}

export function aggregateBranchArrivals(rows: BranchArrivalRow[]): BranchMetricRow[] {
  return BRANCHES.map((branch) => ({
    branch,
    metric: "arrivals",
    value: rows.filter((r) => classifyBranch(r.field123456) === branch).length,
  }));
}

export function aggregateBranchCoordinations(rows: BranchCoordinationRow[]): BranchMetricRow[] {
  return BRANCHES.map((branch) => ({
    branch,
    metric: "coordinations",
    value: rows.filter((r) => classifyBranch(r.field123456) === branch).length,
  }));
}

export function aggregateBranchClosings(rows: BranchClosingRow[]): BranchMetricRow[] {
  const out: BranchMetricRow[] = [];
  for (const branch of BRANCHES) {
    const branchRows = rows.filter((r) => classifyBranch(r.field123456) === branch);
    out.push({ branch, metric: "closings", value: branchRows.length });
    out.push({ branch, metric: "revenue", value: branchRows.reduce((s, r) => s + (r.field1234567 ?? 0), 0) });
  }
  return out;
}

// Cross-tab: within each branch, how much of it is ymax/body/tech/doctor/mira
// dry -- division classified by `type`, same rule as every other non-leads
// metric (confirmed 2026-08-23: Meital wants this nested under the branch).
export type BranchDivisionMetricRow = { branch: Branch; division: Division; metric: string; value: number };

export function aggregateBranchDivisionArrivals(rows: BranchArrivalRow[]): BranchDivisionMetricRow[] {
  const out: BranchDivisionMetricRow[] = [];
  for (const branch of BRANCHES) {
    const branchRows = rows.filter((r) => classifyBranch(r.field123456) === branch);
    for (const division of DIVISIONS) {
      const value = branchRows.filter((r) => classifyDivisionFromType(r.type) === division).length;
      out.push({ branch, division, metric: "arrivals", value });
    }
  }
  return out;
}

export function aggregateBranchDivisionCoordinations(rows: BranchCoordinationRow[]): BranchDivisionMetricRow[] {
  const out: BranchDivisionMetricRow[] = [];
  for (const branch of BRANCHES) {
    const branchRows = rows.filter((r) => classifyBranch(r.field123456) === branch);
    for (const division of DIVISIONS) {
      const value = branchRows.filter((r) => classifyDivisionFromType(r.type) === division).length;
      out.push({ branch, division, metric: "coordinations", value });
    }
  }
  return out;
}

export function aggregateBranchDivisionClosings(rows: BranchClosingRow[]): BranchDivisionMetricRow[] {
  const out: BranchDivisionMetricRow[] = [];
  for (const branch of BRANCHES) {
    const branchRows = rows.filter((r) => classifyBranch(r.field123456) === branch);
    for (const division of DIVISIONS) {
      const divisionRows = branchRows.filter((r) => classifyDivisionFromType(r.type) === division);
      out.push({ branch, division, metric: "closings", value: divisionRows.length });
      out.push({
        branch,
        division,
        metric: "revenue",
        value: divisionRows.reduce((s, r) => s + (r.field1234567 ?? 0), 0),
      });
    }
  }
  return out;
}

// Cross-tab: within each branch, how much of it is per sales rep (יועצת,
// field1234). Unlike division, rep isn't a fixed enum -- it's an open Zoho
// picklist -- so rows with no rep set are simply skipped here rather than
// stored as an "unassigned" bucket; the branch-wide total in
// zoho_branch_metrics already includes them, so the UI can show the
// difference (branch total minus the sum of rep rows) as an unassigned
// residual without this table needing a NULL-like sentinel key.
export type BranchRepMetricRow = { branch: Branch; rep: string; metric: string; value: number };

export function aggregateBranchRepArrivals(rows: BranchArrivalRow[]): BranchRepMetricRow[] {
  const out: BranchRepMetricRow[] = [];
  for (const branch of BRANCHES) {
    const branchRows = rows.filter((r) => classifyBranch(r.field123456) === branch);
    const byRep = new Map<string, number>();
    for (const r of branchRows) {
      const rep = (r.field1234 ?? "").trim();
      if (!rep) continue;
      byRep.set(rep, (byRep.get(rep) ?? 0) + 1);
    }
    for (const [rep, value] of byRep) out.push({ branch, rep, metric: "arrivals", value });
  }
  return out;
}

export function aggregateBranchRepClosings(rows: BranchClosingRow[]): BranchRepMetricRow[] {
  const out: BranchRepMetricRow[] = [];
  for (const branch of BRANCHES) {
    const branchRows = rows.filter((r) => classifyBranch(r.field123456) === branch);
    const byRep = new Map<string, number>();
    for (const r of branchRows) {
      const rep = (r.field1234 ?? "").trim();
      if (!rep) continue;
      byRep.set(rep, (byRep.get(rep) ?? 0) + 1);
    }
    for (const [rep, value] of byRep) out.push({ branch, rep, metric: "closings", value });
  }
  return out;
}

// Cross-tab: rep x division (by `type`) within each branch -- feeds the
// "יועצות" tab ("how much did each advisor close in ymax / doctor / ...").
// Same skip rules as the rep cross-tab above (no rep -> skipped), plus rows
// whose type doesn't map to a division are skipped too; the UI shows both
// as residuals against the rep/branch totals.
export type BranchRepDivisionMetricRow = {
  branch: Branch;
  rep: string;
  division: Division;
  metric: string;
  value: number;
};

function aggregateBranchRepDivision<T extends { field123456?: string; field1234?: string; type?: string }>(
  rows: T[],
  metrics: { metric: string; valueOf: (r: T) => number }[]
): BranchRepDivisionMetricRow[] {
  const sums = new Map<string, number>();
  for (const r of rows) {
    const branch = classifyBranch(r.field123456);
    const rep = (r.field1234 ?? "").trim();
    const division = classifyDivisionFromType(r.type);
    if (!branch || !rep || !division) continue;
    for (const m of metrics) {
      const key = `${branch}||${rep}||${division}||${m.metric}`;
      sums.set(key, (sums.get(key) ?? 0) + m.valueOf(r));
    }
  }
  return [...sums].map(([key, value]) => {
    const [branch, rep, division, metric] = key.split("||") as [Branch, string, Division, string];
    return { branch, rep, division, metric, value };
  });
}

export function aggregateBranchRepDivisionArrivals(rows: BranchArrivalRow[]): BranchRepDivisionMetricRow[] {
  return aggregateBranchRepDivision(rows, [{ metric: "arrivals", valueOf: () => 1 }]);
}

// Arrival cohort (Ortal's branch/consultant reports, Dec 2026): of THIS
// month's arrivals (field13 in range), how many closed and for how much,
// money split ממומן+אורגני vs דיוור. Verified 2026-12-14 to match her
// numbers exactly (e.g. ר"ג ymax 93 / 65 / ₪356,615 / ₪50,318).
const COHORT_METRICS: { metric: string; valueOf: (r: BranchArrivalRow) => number }[] = [
  { metric: "cohort_closings", valueOf: (r) => (r.Lead_Status === "1נסגרה עסקה" ? 1 : 0) },
  {
    metric: "cohort_revenue_fo",
    valueOf: (r) =>
      r.Lead_Status === "1נסגרה עסקה" && !isMailingSource(r.Lead_Source) ? (r.field1234567 ?? 0) : 0,
  },
  {
    metric: "cohort_revenue_mailing",
    valueOf: (r) =>
      r.Lead_Status === "1נסגרה עסקה" && isMailingSource(r.Lead_Source) ? (r.field1234567 ?? 0) : 0,
  },
];

export function aggregateBranchDivisionCohort(rows: BranchArrivalRow[]): BranchDivisionMetricRow[] {
  const out: BranchDivisionMetricRow[] = [];
  for (const branch of BRANCHES) {
    const branchRows = rows.filter((r) => classifyBranch(r.field123456) === branch);
    for (const division of DIVISIONS) {
      const divisionRows = branchRows.filter((r) => classifyDivisionFromType(r.type) === division);
      for (const m of COHORT_METRICS) {
        out.push({ branch, division, metric: m.metric, value: divisionRows.reduce((s, r) => s + m.valueOf(r), 0) });
      }
    }
  }
  return out;
}

export function aggregateBranchRepDivisionCohort(rows: BranchArrivalRow[]): BranchRepDivisionMetricRow[] {
  return aggregateBranchRepDivision(rows, COHORT_METRICS);
}

export function aggregateBranchRepDivisionClosings(rows: BranchClosingRow[]): BranchRepDivisionMetricRow[] {
  return aggregateBranchRepDivision(rows, [
    { metric: "closings", valueOf: () => 1 },
    { metric: "revenue", valueOf: (r) => r.field1234567 ?? 0 },
  ]);
}

// Mailing leads use Tag (not Created_Time), so they're a separate metric
// from leads_funded/leads_organic above, division still by Lead_Source text
// (Tag content isn't a reliable division signal -- e.g. a "לגוף" tag can sit
// on a type=doctor record).
// Whether a tagged lead counts toward the mailing LEADS number -- Meital's
// Zoho report filter: type not empty AND מעקב פניה not one of
// MAILING_LEAD_FIELD90_EXCLUSIONS (empty field90 counts). Lead count only;
// funnel metrics keep every tagged lead.
export function isCountedMailingLead(row: MailingLeadRow): boolean {
  if (!(row.type ?? "").trim()) return false;
  return !MAILING_LEAD_FIELD90_EXCLUSIONS.includes(row.field90 ?? "");
}

export function aggregateMailingLeads(rows: MailingLeadRow[]): MetricRow[] {
  const out: MetricRow[] = [];
  const counted = rows.filter(isCountedMailingLead);
  for (const division of DIVISIONS) {
    const count = counted.filter((r) => classifyDivisionFromSource(r.Lead_Source, r.type) === division).length;
    out.push({ division, metric: "leads_mailing", value: count });
  }
  return out;
}

// Per-tag breakdown of the same mailing leads (confirmed 2026-09-28): each
// Tag value is a numbered WhatsApp send-batch name + month (e.g.
// "8 התפספסנו ספטמבר 26"), a finer dimension than the leads_mailing/
// coordinations_mailing/... division totals above. Every lead observed so
// far carries exactly one tag, but this fans a lead out across all of its
// tags in case that ever changes. Same field semantics as every other
// funnel metric in this file (field91 not null = תיאום set, Lead_Status in
// ('1לא נסגר','1נסגרה עסקה') = הגעה, Lead_Status='1נסגרה עסקה' = סגירה,
// field1234567 summed over closed rows = revenue) -- just grouped by
// (division, tag) instead of by month-range alone.
export type MailingTagMetricRow = { division: Division; tag: string; metric: string; value: number };

export function aggregateMailingLeadsByTag(rows: MailingLeadRow[]): MailingTagMetricRow[] {
  const acc = new Map<
    string,
    { division: Division; tag: string; leads: number; coordinations: number; arrivals: number; closings: number; revenue: number }
  >();

  for (const row of rows) {
    const division = classifyDivisionFromSource(row.Lead_Source, row.type);
    if (!division) continue;
    const hasCoordination = Boolean(row.field91);
    const isArrival = row.Lead_Status === "1לא נסגר" || row.Lead_Status === "1נסגרה עסקה";
    const isClosing = row.Lead_Status === "1נסגרה עסקה";
    const tags = row.tags.length > 0 ? row.tags : ["(ללא תגית)"];

    for (const tag of tags) {
      const key = `${division} ${tag}`;
      let entry = acc.get(key);
      if (!entry) {
        entry = { division, tag, leads: 0, coordinations: 0, arrivals: 0, closings: 0, revenue: 0 };
        acc.set(key, entry);
      }
      if (isCountedMailingLead(row)) entry.leads += 1;
      if (hasCoordination) entry.coordinations += 1;
      if (isArrival) entry.arrivals += 1;
      if (isClosing) {
        entry.closings += 1;
        entry.revenue += row.field1234567 ?? 0;
      }
    }
  }

  const out: MailingTagMetricRow[] = [];
  for (const { division, tag, leads, coordinations, arrivals, closings, revenue } of acc.values()) {
    out.push({ division, tag, metric: "leads", value: leads });
    out.push({ division, tag, metric: "coordinations", value: coordinations });
    out.push({ division, tag, metric: "arrivals", value: arrivals });
    out.push({ division, tag, metric: "closings", value: closings });
    out.push({ division, tag, metric: "revenue", value: revenue });
  }
  return out;
}
