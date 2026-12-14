// Branch & consultant reports in Ortal's format (Dec 2026).
//
// Money (סה"כ ראפיד, ירוקים) = Rapid's treatment plans report, תקבולים
// (Meital 2026-12-14). Products aren't treatment plans, so the products row
// keeps coming from the Rapid sales report.
// Zoho side = this month's arrivals cohort: arrivals, how many of them closed,
// and that money split ממומן+אורגני / דיוור (matches Ortal's numbers exactly).
// ספה / שדרוגים / שונות = סה"כ − ממומן+אורגני − דיוור − ירוקים.
// % קד"ב = actual ÷ (target × workdays elapsed ÷ workdays in month).
import type { Branch, Division } from "@/lib/zoho/transform";
import type {
  BranchDivisionMetrics,
  BranchReportsData,
  ConsultantTargetRow,
  RapidRepDivisionRow,
  RepDivisionMetricRow,
} from "@/lib/dashboard/getDashboardData";

export type ReportDomain = "ymax" | "tech" | "body" | "doctor" | "products";
export const REPORT_DOMAINS: ReportDomain[] = ["ymax", "tech", "body", "doctor", "products"];
export const REPORT_DOMAIN_LABELS: Record<ReportDomain, string> = {
  ymax: "ymax",
  tech: "טכנולוגי",
  body: "הסרת שיער גוף",
  doctor: "דוקטור",
  products: "מוצרים",
};
export const REPORT_BRANCHES: Branch[] = ["ramat_gan", "rishon", "jerusalem", "haifa"];
export const BRANCH_LABELS: Record<Branch, string> = {
  ramat_gan: "רמת גן",
  rishon: "ראשון לציון",
  jerusalem: "ירושלים",
  haifa: "חיפה",
};

// Zoho divisions -> report domains (mira dry is part of טכנולוגי).
const DIVISION_TO_DOMAIN: Record<Division, ReportDomain> = {
  ymax: "ymax",
  tech: "tech",
  mira_dry: "tech",
  body: "body",
  doctor: "doctor",
};

export type Pace = { target: number | null; actual: number; pct: number | null };

export function pace(actual: number, target: number | null, elapsed: number, total: number): Pace {
  if (!target || target <= 0 || total <= 0 || elapsed <= 0) return { target: target || null, actual, pct: null };
  return { target, actual, pct: actual / (target * (elapsed / total)) };
}

export function paceStatus(pct: number | null): "good" | "warn" | "bad" | null {
  if (pct === null) return null;
  if (pct >= 1) return "good";
  if (pct >= 0.8) return "warn";
  return "bad";
}

// ---- name matching (Rapid full name <-> Zoho value / target sheet name) ----
const norm = (s: string) =>
  s
    .trim()
    .replace(/יי/g, "י")
    .replace(/["׳']/g, "")
    .replace(/\s+/g, " ");
const firstToken = (s: string) => norm(s).split(" ")[0];

export function matchName(name: string, pool: string[]): string | null {
  const n = norm(name);
  return (
    pool.find((p) => norm(p) === n) ??
    pool.find((p) => norm(p).startsWith(n + " ") || n.startsWith(norm(p) + " ")) ??
    pool.find((p) => firstToken(p) === firstToken(n) && (!norm(p).includes(" ") || !n.includes(" "))) ??
    null
  );
}

// Generic Rapid "consultants" that are really a branch desk.
const DESK_BRANCH: Record<string, Branch> = {
  "יעוץ ומכירה ראשלצ": "rishon",
  "יעוצים רג": "ramat_gan",
};

export function rapidRepBranchMap(
  consultantTargets: ConsultantTargetRow[],
  rapidRepRevenueByBranch: Record<Branch, Record<string, number>>
): (rep: string | null) => Branch | null {
  const best = new Map<string, { branch: Branch; amount: number }>();
  for (const b of REPORT_BRANCHES) {
    for (const [rep, amount] of Object.entries(rapidRepRevenueByBranch[b] ?? {})) {
      const cur = best.get(rep);
      if (!cur || amount > cur.amount) best.set(rep, { branch: b, amount });
    }
  }
  const fromTargets = new Map(consultantTargets.filter((c) => c.rapidName && c.branch).map((c) => [c.rapidName!, c.branch!]));
  return (rep) => {
    if (!rep) return null;
    return fromTargets.get(rep) ?? DESK_BRANCH[rep] ?? best.get(rep)?.branch ?? null;
  };
}

// ---------------------------------------------------------------- branches
export type BranchDomainRow = {
  domain: ReportDomain;
  arrivals: number;
  closings: number;
  fundedOrganic: Pace;
  mailing: Pace;
  referrals: Pace;
  spa: Pace;
  total: Pace;
};
export type BranchReport = { branch: Branch; rows: BranchDomainRow[]; totals: BranchDomainRow };

type CohortMetrics = BranchDivisionMetrics & {
  cohort_closings?: number;
  cohort_revenue_fo?: number;
  cohort_revenue_mailing?: number;
};

export function buildBranchReports(args: {
  reports: BranchReportsData;
  branchDivisionMetrics: Record<Branch, Record<Division, BranchDivisionMetrics>>;
  rapidRepDivisionRevenue: RapidRepDivisionRow[];
  rapidRepRevenueByBranch: Record<Branch, Record<string, number>>;
  workDaysElapsed: number;
  workDaysInMonth: number;
}): { branches: BranchReport[]; unassignedPlans: number; otherPlans: number } {
  const { reports, workDaysElapsed: e, workDaysInMonth: n } = args;
  const branchOf = rapidRepBranchMap(reports.consultantTargets, args.rapidRepRevenueByBranch);

  // plans money per branch x domain (all / ירוקים only)
  const plans = new Map<string, { all: number; ref: number }>();
  let unassignedPlans = 0;
  let otherPlans = 0;
  for (const p of reports.plans) {
    const b = branchOf(p.rep);
    if (!b) {
      unassignedPlans += p.receipts;
      continue;
    }
    if (p.domain === "other") {
      otherPlans += p.receipts;
      continue;
    }
    const key = `${b}||${p.domain}`;
    const cur = plans.get(key) ?? { all: 0, ref: 0 };
    cur.all += p.receipts;
    if (p.isReferral) cur.ref += p.receipts;
    plans.set(key, cur);
  }
  const products = new Map<Branch, number>();
  for (const r of args.rapidRepDivisionRevenue) {
    if (r.division === "products") products.set(r.branch, (products.get(r.branch) ?? 0) + r.amount);
  }

  const branches: BranchReport[] = [];
  for (const b of REPORT_BRANCHES) {
    const rows: BranchDomainRow[] = [];
    for (const d of REPORT_DOMAINS) {
      const t = reports.branchTargets.find((x) => x.branch === b && x.domain === d);
      let arrivals = 0,
        closings = 0,
        fo = 0,
        mail = 0;
      for (const [div, dom] of Object.entries(DIVISION_TO_DOMAIN) as [Division, ReportDomain][]) {
        if (dom !== d) continue;
        const m = args.branchDivisionMetrics[b]?.[div] as CohortMetrics | undefined;
        if (!m) continue;
        arrivals += m.arrivals ?? 0;
        closings += m.cohort_closings ?? m.closings ?? 0;
        fo += m.cohort_revenue_fo ?? 0;
        mail += m.cohort_revenue_mailing ?? 0;
      }
      const money = d === "products" ? { all: products.get(b) ?? 0, ref: 0 } : (plans.get(`${b}||${d}`) ?? { all: 0, ref: 0 });
      const target = t?.target ?? null;
      const part = (pctOf: number | null | undefined) => (target && pctOf != null ? target * pctOf : null);
      const isProducts = d === "products";
      rows.push({
        domain: d,
        arrivals,
        closings,
        fundedOrganic: pace(isProducts ? 0 : fo, part(t?.pctFundedOrganic), e, n),
        mailing: pace(isProducts ? 0 : mail, part(t?.pctMailing), e, n),
        referrals: pace(money.ref, part(t?.pctReferrals), e, n),
        spa: pace(isProducts ? 0 : money.all - fo - mail - money.ref, part(t?.pctSpa), e, n),
        total: pace(money.all, target, e, n),
      });
    }
    const sumPace = (k: "fundedOrganic" | "mailing" | "referrals" | "spa" | "total"): Pace => {
      const actual = rows.reduce((s, r) => s + r[k].actual, 0);
      const targets = rows.map((r) => r[k].target).filter((x): x is number => x !== null);
      return pace(actual, targets.length ? targets.reduce((s, x) => s + x, 0) : null, e, n);
    };
    const totals: BranchDomainRow = {
      domain: "ymax",
      arrivals: rows.reduce((s, r) => s + r.arrivals, 0),
      closings: rows.reduce((s, r) => s + r.closings, 0),
      fundedOrganic: sumPace("fundedOrganic"),
      mailing: sumPace("mailing"),
      referrals: sumPace("referrals"),
      spa: sumPace("spa"),
      total: sumPace("total"),
    };
    const active = totals.arrivals > 0 || totals.total.actual > 0 || (totals.total.target ?? 0) > 0;
    if (active) branches.push({ branch: b, rows, totals });
  }
  return { branches, unassignedPlans, otherPlans };
}

// -------------------------------------------------------------- consultants
export type DomainFunnel = { arrivals: number; closings: number };
export type ConsultantReport = {
  name: string;
  rapidName: string | null;
  zohoName: string | null;
  branch: Branch | null;
  hasTarget: boolean;
  total: Pace;
  arrivals: number;
  closings: number;
  crmMoney: number;
  byDomain: Record<Exclude<ReportDomain, "products">, DomainFunnel>;
  referrals: number;
  spa: number;
};

const FUNNEL_DOMAINS: Exclude<ReportDomain, "products">[] = ["ymax", "tech", "body", "doctor"];

export function buildConsultantReports(args: {
  reports: BranchReportsData;
  repDivisionMetrics: RepDivisionMetricRow[];
  rapidRepRevenueByBranch: Record<Branch, Record<string, number>>;
  workDaysElapsed: number;
  workDaysInMonth: number;
  // consultants without a target are listed when they had at least this
  // much plans money or any Zoho arrival
  minUntargetedAmount?: number;
}): { consultants: ConsultantReport[]; unassigned: { amount: number; top: { rep: string; amount: number }[] } } {
  const { reports, workDaysElapsed: e, workDaysInMonth: n } = args;
  const min = args.minUntargetedAmount ?? 20000;
  const branchOf = rapidRepBranchMap(reports.consultantTargets, args.rapidRepRevenueByBranch);

  const plansByRep = new Map<string, { all: number; ref: number }>();
  for (const p of reports.plans) {
    const key = p.rep ?? "";
    const cur = plansByRep.get(key) ?? { all: 0, ref: 0 };
    cur.all += p.receipts;
    if (p.isReferral) cur.ref += p.receipts;
    plansByRep.set(key, cur);
  }
  const zohoNames = [...new Set(args.repDivisionMetrics.map((r) => r.rep))];

  type Ident = { name: string; rapidName: string | null; zohoName: string | null; branch: Branch | null; target: number | null };
  const idents: Ident[] = reports.consultantTargets.map((c) => ({
    name: c.name,
    rapidName: c.rapidName,
    zohoName: c.zohoName ?? matchName(c.rapidName ?? c.name, zohoNames),
    branch: c.branch ?? branchOf(c.rapidName),
    target: c.target || null,
  }));
  const taken = new Set(idents.map((i) => i.rapidName).filter(Boolean));
  for (const [rep, money] of plansByRep) {
    if (!rep || taken.has(rep) || DESK_BRANCH[rep]) continue;
    const zohoName = matchName(rep, zohoNames);
    const hasArrivals = zohoName
      ? args.repDivisionMetrics.some((r) => r.rep === zohoName && r.metric === "arrivals" && r.value > 0)
      : false;
    if (money.all < min && !hasArrivals) continue;
    idents.push({ name: rep, rapidName: rep, zohoName, branch: branchOf(rep), target: null });
    taken.add(rep);
  }

  const consultants = idents.map((i): ConsultantReport => {
    const rows = i.zohoName ? args.repDivisionMetrics.filter((r) => r.rep === i.zohoName) : [];
    const byDomain = Object.fromEntries(FUNNEL_DOMAINS.map((d) => [d, { arrivals: 0, closings: 0 }])) as ConsultantReport["byDomain"];
    let crmMoney = 0;
    for (const r of rows) {
      const d = DIVISION_TO_DOMAIN[r.division] as Exclude<ReportDomain, "products">;
      if (r.metric === "arrivals") byDomain[d].arrivals += r.value;
      if (r.metric === "cohort_closings") byDomain[d].closings += r.value;
      if (r.metric === "cohort_revenue_fo" || r.metric === "cohort_revenue_mailing") crmMoney += r.value;
    }
    const money = (i.rapidName && plansByRep.get(i.rapidName)) || { all: 0, ref: 0 };
    const arrivals = FUNNEL_DOMAINS.reduce((s, d) => s + byDomain[d].arrivals, 0);
    const closings = FUNNEL_DOMAINS.reduce((s, d) => s + byDomain[d].closings, 0);
    return {
      name: i.name,
      rapidName: i.rapidName,
      zohoName: i.zohoName,
      branch: i.branch,
      hasTarget: i.target !== null,
      total: pace(money.all, i.target, e, n),
      arrivals,
      closings,
      crmMoney,
      byDomain,
      referrals: money.ref,
      spa: money.all - crmMoney - money.ref,
    };
  });

  const unassignedReps = [...plansByRep]
    .filter(([rep]) => !taken.has(rep))
    .map(([rep, m]) => ({ rep: rep || "(ללא יועצת)", amount: m.all }))
    .sort((a, b) => b.amount - a.amount);
  return {
    consultants,
    unassigned: { amount: unassignedReps.reduce((s, r) => s + r.amount, 0), top: unassignedReps.slice(0, 3) },
  };
}
