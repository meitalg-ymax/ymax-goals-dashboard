"use client";

import { useState } from "react";
import { formatCurrency, formatNumber } from "@/lib/metrics/format";
import type { Branch } from "@/lib/zoho/transform";
import type { BranchReportsData, RepDivisionMetricRow } from "@/lib/dashboard/getDashboardData";
import {
  BRANCH_LABELS,
  REPORT_BRANCHES,
  buildConsultantReports,
  paceStatus,
  type ConsultantReport,
} from "@/lib/dashboard/branchReports";

// "יועצות" -- Ortal's "דוח יועצות" (Dec 2026). Money from Rapid's treatment
// plans report (by "צוות מכירות", תקבולים); funnel from Zoho (this month's
// arrivals and how many of them closed). See lib/dashboard/branchReports.ts.

const FUNNEL: { key: keyof ConsultantReport["byDomain"]; label: string }[] = [
  { key: "ymax", label: "ymax" },
  { key: "tech", label: "טכנולוגי" },
  { key: "body", label: "גוף" },
  { key: "doctor", label: "דוקטור" },
];

type SortKey = "pace" | "actual" | "closeRate" | "branch";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "branch", label: "לפי סניף" },
  { id: "pace", label: "% קד״ב" },
  { id: "actual", label: "ביצוע ₪" },
  { id: "closeRate", label: "% סגירה" },
];

const pctText = (p: number | null) => (p === null ? "—" : `${Math.round(p * 100)}%`);
const rate = (closings: number, arrivals: number) => (arrivals > 0 ? closings / arrivals : null);

function FunnelCells({ arrivals, closings }: { arrivals: number; closings: number }) {
  if (arrivals === 0 && closings === 0)
    return (
      <>
        <td className="orep-num orep-group-start orep-muted">—</td>
        <td className="orep-num orep-muted">—</td>
        <td className="orep-num orep-muted">—</td>
      </>
    );
  return (
    <>
      <td className="orep-num orep-group-start">{formatNumber(arrivals)}</td>
      <td className="orep-num">{formatNumber(closings)}</td>
      <td className="orep-num">{pctText(rate(closings, arrivals))}</td>
    </>
  );
}

export function ConsultantReportTab({
  reports,
  repDivisionMetrics,
  rapidRepRevenueByBranch,
  workDaysElapsed,
  workDaysInMonth,
}: {
  reports: BranchReportsData;
  repDivisionMetrics: RepDivisionMetricRow[];
  rapidRepRevenueByBranch: Record<Branch, Record<string, number>>;
  workDaysElapsed: number;
  workDaysInMonth: number;
}) {
  const [branchFilter, setBranchFilter] = useState<Branch | "all">("all");
  const [sort, setSort] = useState<SortKey>("branch");
  const { consultants, unassigned } = buildConsultantReports({
    reports,
    repDivisionMetrics,
    rapidRepRevenueByBranch,
    workDaysElapsed,
    workDaysInMonth,
  });
  const remainingDays = Math.max(0, workDaysInMonth - workDaysElapsed);
  const activeBranches = REPORT_BRANCHES.filter((b) => consultants.some((c) => c.branch === b));

  const rows = consultants
    .filter((c) => branchFilter === "all" || c.branch === branchFilter)
    .sort((a, b) => {
      if (a.hasTarget !== b.hasTarget) return a.hasTarget ? -1 : 1;
      if (sort === "pace") return (b.total.pct ?? -1) - (a.total.pct ?? -1);
      if (sort === "actual") return b.total.actual - a.total.actual;
      if (sort === "closeRate") return (rate(b.closings, b.arrivals) ?? -1) - (rate(a.closings, a.arrivals) ?? -1);
      const bi = (c: ConsultantReport) => (c.branch ? REPORT_BRANCHES.indexOf(c.branch) : 99);
      return bi(a) - bi(b) || (b.total.target ?? 0) - (a.total.target ?? 0);
    });

  const withTarget = rows.filter((c) => c.hasTarget);
  const sum = (f: (c: ConsultantReport) => number) => withTarget.reduce((s, c) => s + f(c), 0);
  const totalTarget = sum((c) => c.total.target ?? 0);
  const totalActual = sum((c) => c.total.actual);
  const totalPct = totalTarget > 0 && workDaysElapsed > 0 ? totalActual / (totalTarget * (workDaysElapsed / workDaysInMonth)) : null;

  return (
    <div className="tabpanel">
      <div className="scope-note">
        <span className="scope-note-icon">ⓘ</span>
        <p>
          <strong>סה״כ ראפיד וירוקים</strong> — מדוח תוכניות הטיפול של ראפיד לפי &quot;צוות מכירות&quot; (תקבולים);
          ירוקים = תוכניות שתכננה ספיר. <strong>הגעות / סגירות / כסף מוקד</strong> — מזוהו, הגעות החודש וכמה מהן נסגרו.
          <strong> ספה / שדרוגים / שונות</strong> = סה״כ ראפיד פחות כסף המוקד ופחות ירוקים. יועצת מסומנת ב-* — ביצוע בלבד,
          בלי יעד, ולא נכללת בסה״כ. יעדים מקובץ &quot;יעדי סניפים&quot;.
        </p>
      </div>

      {reports.plans.length === 0 && (
        <div className="missing-card">
          <div className="mc-text">
            <span className="mc-title">חסר דוח תוכניות טיפול לחודש הזה</span>
            <span className="mc-sub">העלו אותו בכפתור &quot;עדכון תוכניות טיפול&quot; למעלה.</span>
          </div>
          <span className="missing-badge">⏳ חסר נתון</span>
        </div>
      )}

      <div className="reps-filters">
        <div className="range-toggle" role="tablist" aria-label="סינון לפי סניף">
          <button type="button" className={branchFilter === "all" ? "active" : undefined} onClick={() => setBranchFilter("all")}>
            כל הסניפים
          </button>
          {activeBranches.map((b) => (
            <button key={b} type="button" className={branchFilter === b ? "active" : undefined} onClick={() => setBranchFilter(b)}>
              {BRANCH_LABELS[b]}
            </button>
          ))}
        </div>
        <div className="range-toggle" role="tablist" aria-label="מיון">
          {SORTS.map((s) => (
            <button key={s.id} type="button" className={sort === s.id ? "active" : undefined} onClick={() => setSort(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <section className="real-card">
        <div className="real-head">
          <div className="real-title">
            <h2>דוח יועצות</h2>
            <span className={`real-badge orep-badge-${paceStatus(totalPct) ?? "none"}`}>
              {formatCurrency(Math.round(totalActual))} מתוך {formatCurrency(totalTarget)} · {pctText(totalPct)} קד״ב
            </span>
          </div>
        </div>
        <div className="orep-scroll">
          <table className="orep-table">
            <thead>
              <tr>
                <th rowSpan={2}>יועצת</th>
                <th rowSpan={2}>סניף</th>
                <th colSpan={4} className="orep-group-start">כסף ראפיד</th>
                <th colSpan={4} className="orep-group-start">מוקד — סה״כ</th>
                {FUNNEL.map((f) => (
                  <th key={f.key} colSpan={3} className="orep-group-start">
                    {f.label}
                  </th>
                ))}
                <th rowSpan={2} className="orep-group-start">ירוקים</th>
                <th rowSpan={2}>ספה / שדרוגים / שונות</th>
              </tr>
              <tr>
                <th className="orep-group-start">יעד</th>
                <th>ביצוע</th>
                <th>% קד״ב</th>
                <th>חסר ליום</th>
                <th className="orep-group-start">הגעות</th>
                <th>סגירות</th>
                <th>%</th>
                <th>כסף</th>
                {FUNNEL.map((f) => (
                  <FunnelHead key={f.key} />
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const status = paceStatus(c.total.pct);
                const need =
                  c.total.target && remainingDays > 0 ? Math.max(0, c.total.target - c.total.actual) / remainingDays : null;
                return (
                  <tr key={c.name}>
                    <th scope="row" className="orep-name">
                      <span className="rep-avatar">{c.name.trim().charAt(0)}</span>
                      {c.name}
                      {!c.hasTarget && "*"}
                    </th>
                    <td>{c.branch ? BRANCH_LABELS[c.branch] : "—"}</td>
                    <td className="orep-num orep-target orep-group-start">{c.total.target ? formatCurrency(c.total.target) : "—"}</td>
                    <td className="orep-num orep-strong">{formatCurrency(Math.round(c.total.actual))}</td>
                    <td className={`orep-num orep-pct ${status ? `orep-${status}` : ""}`}>{pctText(c.total.pct)}</td>
                    <td className="orep-num">{need === null ? "—" : formatCurrency(Math.round(need))}</td>
                    <FunnelCells arrivals={c.arrivals} closings={c.closings} />
                    <td className="orep-num">{c.crmMoney ? formatCurrency(Math.round(c.crmMoney)) : "—"}</td>
                    {FUNNEL.map((f) => (
                      <FunnelCells key={f.key} arrivals={c.byDomain[f.key].arrivals} closings={c.byDomain[f.key].closings} />
                    ))}
                    <td className="orep-num orep-group-start">{c.referrals ? formatCurrency(Math.round(c.referrals)) : "—"}</td>
                    <td className={`orep-num${c.spa < 0 ? " orep-neg" : ""}`}>{formatCurrency(Math.round(c.spa))}</td>
                  </tr>
                );
              })}
              <tr className="orep-total">
                <th scope="row">סה״כ יועצות עם יעד</th>
                <td />
                <td className="orep-num orep-group-start">{formatCurrency(totalTarget)}</td>
                <td className="orep-num">{formatCurrency(Math.round(totalActual))}</td>
                <td className={`orep-num orep-pct orep-${paceStatus(totalPct) ?? "none"}`}>{pctText(totalPct)}</td>
                <td className="orep-num">
                  {remainingDays > 0 && totalTarget > 0
                    ? formatCurrency(Math.round(Math.max(0, totalTarget - totalActual) / remainingDays))
                    : "—"}
                </td>
                <FunnelCells arrivals={sum((c) => c.arrivals)} closings={sum((c) => c.closings)} />
                <td className="orep-num">{formatCurrency(Math.round(sum((c) => c.crmMoney)))}</td>
                {FUNNEL.map((f) => (
                  <FunnelCells
                    key={f.key}
                    arrivals={sum((c) => c.byDomain[f.key].arrivals)}
                    closings={sum((c) => c.byDomain[f.key].closings)}
                  />
                ))}
                <td className="orep-num orep-group-start">{formatCurrency(Math.round(sum((c) => c.referrals)))}</td>
                <td className="orep-num">{formatCurrency(Math.round(sum((c) => c.spa)))}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {unassigned.amount > 0 && (
          <p className="channel-note">
            לא מופיע בטבלה (דסקים, בלי יועצת, ויועצות עם סכום קטן): {formatCurrency(Math.round(unassigned.amount))} (
            {unassigned.top.map((u) => `${u.rep} ${formatCurrency(Math.round(u.amount))}`).join(" · ")})
          </p>
        )}
      </section>
    </div>
  );
}

function FunnelHead() {
  return (
    <>
      <th className="orep-group-start">הגעות</th>
      <th>סגירות</th>
      <th>%</th>
    </>
  );
}
