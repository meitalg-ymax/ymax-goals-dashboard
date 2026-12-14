import { runCoqlAll } from "./coql";
import { andAll } from "./coqlHelpers";
import type { MonthRange } from "./dateRanges";
import { customDateTimeRange } from "./dateRanges";

// tech is a rollup of these `type` values (confirmed methodology). mira dry
// used to roll up into tech too, but is now its own division (2026-08-11) --
// handled separately in transform.ts, not part of this list.
export const TECH_TYPE_VALUES = ["anti aging", "acne", "pigmentation", "post acne"];

const HEBREW_MONTHS = [
  "ינואר",
  "פברואר",
  "מרץ",
  "אפריל",
  "מאי",
  "יוני",
  "יולי",
  "אוגוסט",
  "ספטמבר",
  "אוקטובר",
  "נובמבר",
  "דצמבר",
];

export function hebrewMonthYearTag(monthDate: Date): string {
  const monthName = HEBREW_MONTHS[monthDate.getUTCMonth()];
  const yy = String(monthDate.getUTCFullYear()).slice(-2);
  return `${monthName} ${yy}`;
}

export type LeadRow = { id: string; Lead_Source?: string; type?: string };

// Lead_Source values that mean "this is actually a mailing-channel lead" --
// excluded from the base leads report so a lead doesn't get double-counted
// there AND in fetchMailingLeadsForMonth (which finds the same leads by Tag,
// not Created_Time, so the two queries can otherwise overlap). Confirmed
// against Meital's own Zoho list-view filter (2026-08-12) -- match hers
// exactly here, don't try to generalize to "contains דיוור". "דיוור - ymax"
// added 2026-08-16: found live in Zoho (6 leads that month, word order
// reversed from the already-excluded "ymax - דיוור") slipping through
// uncaught and inflating ymax's organic leads count. "נואל" added
// 2026-09-08 (Meital's correction) -- distinct from "נאל" above, not a typo
// of it; was slipping through uncaught and inflating ymax's organic count
// the same way.
const MAILING_SOURCE_EXCLUSIONS = [
  "דיוור - הזרקות",
  "ymax - דיוור",
  "דיוור - ymax",
  "נאל",
  "נואל",
  "דיוור וואצאפ",
  "דיוור - גוף",
];

// Leads created this month -- classified ממומן/אורגני/division by Lead_Source
// text (NOT by `type`, per the standing rule). Two COQL-side filters added
// 2026-08-12 to match Meital's own Zoho list-view filter exactly: type must
// be set (a lead with no type at all isn't in her report either, even if
// Lead_Source alone would resolve a division), and the known mailing-source
// values are excluded up front. Division/paid-organic classification itself
// still happens in transform.ts.
function leadsBaseFilters(fromDateTimeStr: string, toDateTimeStr: string): string[] {
  return [
    `Created_Time >= '${fromDateTimeStr}'`,
    `Created_Time <= '${toDateTimeStr}'`,
    `type is not null`,
    ...MAILING_SOURCE_EXCLUSIONS.map((s) => `Lead_Source not like '%${s}%'`),
  ];
}

export async function fetchLeadsForMonth(range: MonthRange): Promise<LeadRow[]> {
  const query = `select id, Lead_Source, type from Leads where ${andAll(
    leadsBaseFilters(range.monthStartDateTimeStr, range.yesterdayEndDateTimeStr)
  )}`;
  return runCoqlAll(query) as Promise<LeadRow[]>;
}

// On-demand report (the "לידים לפי תאריך" tab) -- an arbitrary caller-picked
// range, fetched live on request rather than from the daily zoho_metrics
// sync. Same filters as fetchLeadsForMonth, just not capped at yesterday.
export async function fetchLeadsForDateRange(fromDateStr: string, toDateStr: string): Promise<LeadRow[]> {
  const { fromDateTimeStr, toDateTimeStr } = customDateTimeRange(fromDateStr, toDateStr);
  const query = `select id, Lead_Source, type from Leads where ${andAll(
    leadsBaseFilters(fromDateTimeStr, toDateTimeStr)
  )}`;
  return runCoqlAll(query) as Promise<LeadRow[]>;
}

export type CoordinationRow = { id: string; Lead_Source?: string; type?: string; field36?: string[] | string | null };

// תיאומים (coordinations/appointments set) for the same "לידים לפי תאריך"
// on-demand report -- field91 ("תאריך התיאום") in the picked range, over
// כלל הלידים with NO Lead_Status restriction. Confirmed with Meital
// 2026-09-08 via her own Zoho filter panel screenshot: the ONLY active
// filter is תאריך התיאום between the two dates -- no Created_Time, no
// status, nothing else. (A same-day detour tried switching this to
// Created_Time-in-range + field91-is-not-null, which produced 146 for
// 1-7 Sep 2026 -- Meital confirmed the right number is 292, i.e. this
// original field91-range version -- so that detour was reverted.)
// Deliberately unlike arrivals (fetchArrivalsForMonth), which requires
// Lead_Status in ('1לא נסגר','1נסגרה עסקה') on field13 -- this counts every
// appointment SET in the range, regardless of whether the lead later showed
// up, didn't show, or hasn't happened yet.
export async function fetchCoordinationsForDateRange(
  fromDateStr: string,
  toDateStr: string
): Promise<CoordinationRow[]> {
  const { fromDateTimeStr, toDateTimeStr } = customDateTimeRange(fromDateStr, toDateStr);
  const query = `select id, Lead_Source, type from Leads where ${andAll([
    `field91 >= '${fromDateTimeStr}'`,
    `field91 <= '${toDateTimeStr}'`,
  ])}`;
  return runCoqlAll(query) as Promise<CoordinationRow[]>;
}

export type InvalidLeadRow = { id: string; Lead_Source?: string; type?: string; field90?: string };

// The specific "מעקב פניה" (field90) disposition values that count as an
// invalid lead -- NOT simply "field90 is not null", which would also match
// in-progress statuses like "ממתין לשיחת המשך" (waiting for follow-up call).
// Narrowed to these 4 reasons only (confirmed with Meital 2026-08-16) --
// "מרחק", "אין מענה נעלם בתהליך המכירה", and "לא הבינה את הפרסום" no longer
// count as invalid.
const INVALID_LEAD_REASONS = ["אי התאמה לטיפול", "פרטי קשר שגויים", "הועבר לסניף", "מכחיש פניה"];

// Invalid leads: ממומן (marketism) leads only, with one of the specific
// invalid-disposition values in field90.
export async function fetchInvalidLeadsForMonth(range: MonthRange): Promise<InvalidLeadRow[]> {
  const reasonList = INVALID_LEAD_REASONS.map((r) => `'${r}'`).join(",");
  const query = `select id, Lead_Source, type, field90 from Leads where ${andAll([
    `Created_Time >= '${range.monthStartDateTimeStr}'`,
    `Created_Time <= '${range.yesterdayEndDateTimeStr}'`,
    `Lead_Source like '%marketism%'`,
    `field90 in (${reasonList})`,
  ])}`;
  return runCoqlAll(query) as Promise<InvalidLeadRow[]>;
}

// On-demand version of the above for the "לידים לפי תאריך" tab -- unlike
// fetchInvalidLeadsForMonth this deliberately does NOT restrict to marketism
// (ממומן) leads: Meital wants to see field90 disposition on אורגני leads too
// here, even though that's not part of the official "invalid_leads_funded"
// metric used elsewhere on the dashboard. The caller splits paid/organic
// itself via classifyPaidOrganic on the returned rows.
export async function fetchInvalidLeadsForDateRange(fromDateStr: string, toDateStr: string): Promise<InvalidLeadRow[]> {
  const { fromDateTimeStr, toDateTimeStr } = customDateTimeRange(fromDateStr, toDateStr);
  const reasonList = INVALID_LEAD_REASONS.map((r) => `'${r}'`).join(",");
  const query = `select id, Lead_Source, type, field90 from Leads where ${andAll([
    `Created_Time >= '${fromDateTimeStr}'`,
    `Created_Time <= '${toDateTimeStr}'`,
    `field90 in (${reasonList})`,
  ])}`;
  return runCoqlAll(query) as Promise<InvalidLeadRow[]>;
}

export type ArrivalRow = { id: string; Lead_Source?: string; type?: string; Lead_Status?: string; field13?: string; field36?: string[] | string | null };

// Arrivals: either final outcome (not-closed or closed) counts as "showed up",
// filtered on the meeting-time field (field13), current month to yesterday.
export async function fetchArrivalsForMonth(range: MonthRange): Promise<ArrivalRow[]> {
  const query = `select id, Lead_Source, type, Lead_Status, field13, field36 from Leads where ${andAll([
    `Lead_Status in ('1לא נסגר','1נסגרה עסקה')`,
    `field13 >= '${range.monthStartDateTimeStr}'`,
    `field13 <= '${range.yesterdayEndDateTimeStr}'`,
  ])}`;
  return runCoqlAll(query) as Promise<ArrivalRow[]>;
}

// Meetings due: every lead whose consultation meeting time (field13) falls
// from the start of the month to yesterday, in ANY status -- arrived,
// no-show, moved... (Meital 2026-12-14: the second תיאומים figure, "לפי זמן
// פגישת ייעוץ", the meetings that were due so far). Arrivals are the subset
// with Lead_Status '1לא נסגר' / '1נסגרה עסקה' (ARRIVAL_STATUSES), so the sync
// fetches this once and derives arrivals from it.
export const ARRIVAL_STATUSES = ["1לא נסגר", "1נסגרה עסקה"];
export async function fetchMeetingsDueForMonth(range: MonthRange): Promise<ArrivalRow[]> {
  const query = `select id, Lead_Source, type, Lead_Status, field13, field36 from Leads where ${andAll([
    `field13 >= '${range.monthStartDateTimeStr}'`,
    `field13 <= '${range.yesterdayEndDateTimeStr}'`,
  ])}`;
  return runCoqlAll(query) as Promise<ArrivalRow[]>;
}

// תיאומים (coordinations/appointments set) for the monthly קד"ב report --
// field91 ("תאריך התיאום"), current month to yesterday, over כלל הלידים
// with NO Lead_Status restriction. Confirmed with Meital 2026-09-08 via her
// own Zoho filter panel screenshot: the ONLY active filter is תאריך התיאום
// between two dates -- no Created_Time, no status, nothing else. (A
// same-day detour tried Created_Time-in-range + field91-is-not-null instead,
// which produced 146 for 1-7 Sep 2026 -- Meital confirmed the right number
// is 292, i.e. this original field91-range version -- so that detour was
// reverted.) Deliberately unlike arrivals (fetchArrivalsForMonth), which
// requires Lead_Status in ('1לא נסגר','1נסגרה עסקה') on field13 -- this
// counts every appointment SET in the range, regardless of whether the lead
// later showed up, didn't show, or hasn't happened yet.
export async function fetchCoordinationsForMonth(range: MonthRange): Promise<CoordinationRow[]> {
  const query = `select id, Lead_Source, type, field36 from Leads where ${andAll([
    `field91 >= '${range.monthStartDateTimeStr}'`,
    `field91 <= '${range.yesterdayEndDateTimeStr}'`,
  ])}`;
  return runCoqlAll(query) as Promise<CoordinationRow[]>;
}

export type ClosingRow = {
  id: string;
  Lead_Source?: string;
  type?: string;
  Lead_Status?: string;
  field_16?: string;
  field1234567?: number;
  field36?: string[] | string | null;
};

// Closings + revenue: closed deals only, filtered on field_16 (plain date,
// not datetime), current month to yesterday. field1234567 (סכום עסקה) is the
// revenue figure summed over these same rows.
export async function fetchClosingsForMonth(range: MonthRange): Promise<ClosingRow[]> {
  const query = `select id, Lead_Source, type, Lead_Status, field_16, field1234567, field36 from Leads where ${andAll(
    [
      `Lead_Status = '1נסגרה עסקה'`,
      `field_16 >= '${range.monthStartDateStr}'`,
      `field_16 <= '${range.yesterdayDateStr}'`,
    ]
  )}`;
  return runCoqlAll(query) as Promise<ClosingRow[]>;
}

// Branch (סניף, field123456) -- only populated once a meeting is scheduled,
// so these three queries mirror the leads/arrivals/closings ones above but
// scoped to `field123456 is not null` instead of a division/type filter, and
// select `type` too so the branch funnel can also be cross-tabbed by
// division (see aggregateBranchDivision* in transform.ts), and `Lead_Source`
// so it can be split by channel -- paid / organic / mailing (classifyChannel).
export type BranchMeetingRow = { id: string; field123456?: string; Lead_Source?: string };

export async function fetchBranchMeetingsForMonth(range: MonthRange): Promise<BranchMeetingRow[]> {
  const query = `select id, field123456, Lead_Source from Leads where ${andAll([
    `Created_Time >= '${range.monthStartDateTimeStr}'`,
    `Created_Time <= '${range.yesterdayEndDateTimeStr}'`,
    `field123456 is not null`,
  ])}`;
  return runCoqlAll(query) as Promise<BranchMeetingRow[]>;
}

export type BranchArrivalRow = {
  id: string;
  field123456?: string;
  Lead_Source?: string;
  type?: string;
  Lead_Status?: string;
  field13?: string;
  field1234?: string;
  field1234567?: number;
};

export async function fetchBranchArrivalsForMonth(range: MonthRange): Promise<BranchArrivalRow[]> {
  const query = `select id, field123456, Lead_Source, type, Lead_Status, field13, field1234, field1234567 from Leads where ${andAll([
    `field123456 is not null`,
    `Lead_Status in ('1לא נסגר','1נסגרה עסקה')`,
    `field13 >= '${range.monthStartDateTimeStr}'`,
    `field13 <= '${range.yesterdayEndDateTimeStr}'`,
  ])}`;
  return runCoqlAll(query) as Promise<BranchArrivalRow[]>;
}

export type BranchCoordinationRow = {
  id: string;
  field123456?: string;
  Lead_Source?: string;
  type?: string;
  field1234?: string;
};

// תיאומים by branch -- same field91-range definition confirmed for the
// division-level coordinations metric (292 for 1-7 Sep 2026, see
// fetchCoordinationsForMonth), narrowed to leads that also have a branch
// attached (field123456 is not null -- only true once a meeting is
// scheduled for the lead, same as every other branch metric here).
export async function fetchBranchCoordinationsForMonth(range: MonthRange): Promise<BranchCoordinationRow[]> {
  const query = `select id, field123456, Lead_Source, type, field1234 from Leads where ${andAll([
    `field123456 is not null`,
    `field91 >= '${range.monthStartDateTimeStr}'`,
    `field91 <= '${range.yesterdayEndDateTimeStr}'`,
  ])}`;
  return runCoqlAll(query) as Promise<BranchCoordinationRow[]>;
}

export type BranchClosingRow = {
  id: string;
  field123456?: string;
  Lead_Source?: string;
  type?: string;
  Lead_Status?: string;
  field_16?: string;
  field1234567?: number;
  field1234?: string;
};

export async function fetchBranchClosingsForMonth(range: MonthRange): Promise<BranchClosingRow[]> {
  const query = `select id, field123456, Lead_Source, type, Lead_Status, field_16, field1234567, field1234 from Leads where ${andAll([
    `field123456 is not null`,
    `Lead_Status = '1נסגרה עסקה'`,
    `field_16 >= '${range.monthStartDateStr}'`,
    `field_16 <= '${range.yesterdayDateStr}'`,
  ])}`;
  return runCoqlAll(query) as Promise<BranchClosingRow[]>;
}

export type MailingLeadRow = {
  id: string;
  Lead_Source?: string;
  type?: string;
  tags: string[];
  Lead_Status?: string;
  field90?: string;
  field91?: string;
  field1234567?: number;
};

// "מעקב פניה" (field90) values that drop a tagged lead from the mailing
// LEADS count -- matches Meital's own Zoho mailing-leads report filter
// (confirmed 2026-10-20 from a screenshot: מעקב פניה "לא נמצא" these 7,
// AND type not empty, AND Tag in the month's tags). Broader than
// INVALID_LEAD_REASONS above on purpose -- a different report. Only the lead
// count uses this; the per-tag funnel (תיאומים/הגעות/סגירות/הכנסה) still
// counts every tagged lead. Empty field90 stays IN (Zoho's "לא נמצא"
// includes nulls), which is why this is applied in transform.ts rather than
// as a COQL "not in" (which would drop nulls too).
export const MAILING_LEAD_FIELD90_EXCLUSIONS = [
  "אי התאמה לטיפול",
  "מרחק",
  "פרטי קשר שגויים",
  "אין מענה נעלם בתהליך המכירה",
  "מכחיש פניה",
  "הועבר לסניף",
  "לא הבינה את הפרסום",
];

// Raw COQL shape before Tag parsing -- Zoho's native multiselect tag field
// (ui_type 209) returns Tag as an array of {name,id,color_code} objects, not
// a plain string (confirmed 2026-09-28 via getFields + a live query).
type RawMailingLeadRow = {
  id: string;
  Lead_Source?: string;
  type?: string;
  Tag?: unknown;
  Lead_Status?: string;
  field90?: string;
  field91?: string;
  field1234567?: number;
};

function extractTagNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((t) => (typeof t === "string" ? t : (t as { name?: string } | null)?.name))
    .filter((n): n is string => Boolean(n));
}

// Mailing leads: Tag contains "<Hebrew month> <YY>" for the CURRENT month --
// these can have any Created_Time (a recurring mailing list, not new leads).
// Also pulls Lead_Status/field91/field1234567 so callers can build a
// per-tag funnel (leads/תיאומים/הגעות/סגירות/הכנסה), not just a lead count --
// see aggregateMailingLeadsByTag in transform.ts.
export async function fetchMailingLeadsForMonth(range: MonthRange): Promise<MailingLeadRow[]> {
  const tag = hebrewMonthYearTag(range.monthDate);
  const query = `select id, Lead_Source, type, Tag, Lead_Status, field90, field91, field1234567 from Leads where Tag like '%${tag}%'`;
  const rows = (await runCoqlAll(query)) as RawMailingLeadRow[];
  return rows.map((r) => ({
    id: r.id,
    Lead_Source: r.Lead_Source,
    type: r.type,
    tags: extractTagNames(r.Tag),
    Lead_Status: r.Lead_Status,
    field90: r.field90,
    field91: r.field91,
    field1234567: r.field1234567,
  }));
}
