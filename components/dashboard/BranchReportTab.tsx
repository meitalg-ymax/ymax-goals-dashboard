"use client";

import { useState } from "react";
import { formatCurrency, formatNumber } from "@/lib/metrics/format";
import type { Branch, Division } from "@/lib/zoho/transform";
import type {
  BranchDivisionMetrics,
  BranchReportsData,
  RapidRepDivisionRow,
} from "@/lib/dashboard/getDashboardData";
import {
  BRANCH_LABELS,
  REPORT_DOMAIN_LABELS,
  buildBranchReports,
  paceStatus,
  type BranchDomainRow,
  type BranchReport,
  type Pace,
} from "@/lib/dashboard/branchReports";

// "לפי סניף" -- Ortal's "דוח יעד וביצוע – סניף" (Dec 2026): per branch x
// domain, the call-center funnel + target / actual / % קד"ב for each money
// channel. See lib/dashboard/branchReports.ts for every definition.

const pctText = (p: number | null) => (p === null ? "—" : `${Math.round(p * 100)}%`);

function DomainRow({ row, label, isTotal }: { row: BranchDomainRow; label: string; isTotal?: boolean }) {
  const closePct = row.arrivals > 0 ? row.closings / row.arrivals : null;
  const isProducts = !isTotal && row.domain === "products";
  return (
    <tr className={isTotal ? "orep-total" : undefined}>
      <th scope="row">{label}</th>
      <td className="orep-num orep-group-start">{isProducts ? "" : formatNumber(row.arrivals)}</td>
      <td className="orep-num">{isProducts ? "" : formatNumber(row.closings)}</td>
      <td className="orep-num">{isProducts ? "" : pctText(closePct)}</td>
      {isProducts ? (
        <td className="orep-group-start orep-muted" colSpan={12}>
          לא תוכניות טיפול — מדוח המכירות של ראפיד
        </td>
      ) : (
        <>
          <PaceGroup p={row.fundedOrganic} />
          <PaceGroup p={row.mailing} />
          <PaceGroup p={row.referrals} />
          <PaceGroup p={row.spa} />
        </>
      )}
      <PaceGroup p={row.total} strong />
    </tr>
  );
}

function PaceGroup({ p, strong }: { p: Pace; strong?: boolean }) {
  const status = paceStatus(p.pct);
  return (
    <>
      <td className="orep-num orep-target orep-group-start">{p.target ? formatCurrency(Math.round(p.target)) : "—"}</td>
      <td className={`orep-num${p.actual < 0 ? " orep-neg" : ""}${strong ? " orep-strong" : ""}`}>
        {p.actual === 0 && !p.target ? "—" : formatCurrency(Math.round(p.actual))}
      </td>
      <td className={`orep-num orep-pct ${status ? `orep-${status}` : ""}`}>{pctText(p.pct)}</td>
    </>
  );
}

function BranchTable({ report, remainingDays }: { report: BranchReport; remainingDays: number }) {
  const missing = report.totals.total.target ? Math.max(0, report.totals.total.target - report.totals.total.actual) : null;
  return (
    <section className="real-card">
      <div className="real-head">
        <div className="real-title">
          <h2>{BRANCH_LABELS[report.branch]}</h2>
          <span className={`real-badge orep-badge-${paceStatus(report.totals.total.pct) ?? "none"}`}>
            {pctText(report.totals.total.pct)} קד״ב
          </span>
        </div>
        {missing !== null && remainingDays > 0 && (
          <span className="orep-need">
            חסר ליעד {formatCurrency(Math.round(missing))} · {formatCurrency(Math.round(missing / remainingDays))} ליום עבודה
          </span>
        )}
      </div>
      <div className="orep-scroll">
        <table className="orep-table">
          <thead>
            <tr>
              <th rowSpan={2}>תחום</th>
              <th colSpan={3} className="orep-group-start">פעילות מוקד</th>
              <th colSpan={3} className="orep-group-start">ממומן + אורגני</th>
              <th colSpan={3} className="orep-group-start">דיוור</th>
              <th colSpan={3} className="orep-group-start">ירוקים</th>
              <th colSpan={3} className="orep-group-start">ספה / שדרוגים / שונות</th>
              <th colSpan={3} className="orep-group-start">סה״כ ראפיד</th>
            </tr>
            <tr>
              <th className="orep-group-start">הגעות</th>
              <th>סגירות</th>
              <th>% סגירה</th>
              {[0, 1, 2, 3, 4].map((i) => (
                <PaceHead key={i} />
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r) => (
              <DomainRow key={r.domain} row={r} label={REPORT_DOMAIN_LABELS[r.domain]} />
            ))}
            <DomainRow row={report.totals} label="סה״כ סניף" isTotal />
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PaceHead() {
  return (
    <>
      <th className="orep-group-start">יעד</th>
      <th>ביצוע</th>
      <th>% קד״ב</th>
    </>
  );
}

export function BranchReportTab({
  reports,
  branchDivisionMetrics,
  rapidRepDivisionRevenue,
  rapidRepRevenueByBranch,
  workDaysElapsed,
  workDaysInMonth,
  asOf,
}: {
  reports: BranchReportsData;
  branchDivisionMetrics: Record<Branch, Record<Division, BranchDivisionMetrics>>;
  rapidRepDivisionRevenue: RapidRepDivisionRow[];
  rapidRepRevenueByBranch: Record<Branch, Record<string, number>>;
  workDaysElapsed: number;
  workDaysInMonth: number;
  asOf: string | null;
}) {
  const [branchFilter, setBranchFilter] = useState<Branch | "all">("all");
  const { branches, unassignedPlans } = buildBranchReports({
    reports,
    branchDivisionMetrics,
    rapidRepDivisionRevenue,
    rapidRepRevenueByBranch,
    workDaysElapsed,
    workDaysInMonth,
  });
  const remainingDays = Math.max(0, workDaysInMonth - workDaysElapsed);
  const hasPlans = reports.plans.length > 0;
  const hasTargets = reports.branchTargets.length > 0;

  const shown = branches.filter((b) => branchFilter === "all" || b.branch === branchFilter);
  const network = branches.reduce(
    (acc, b) => ({
      arrivals: acc.arrivals + b.totals.arrivals,
      closings: acc.closings + b.totals.closings,
      target: acc.target + (b.totals.total.target ?? 0),
      actual: acc.actual + b.totals.total.actual,
    }),
    { arrivals: 0, closings: 0, target: 0, actual: 0 }
  );
  const networkPct =
    network.target > 0 && workDaysElapsed > 0 ? network.actual / (network.target * (workDaysElapsed / workDaysInMonth)) : null;

  return (
    <div className="tabpanel">
      <div className="scope-note">
        <span className="scope-note-icon">ⓘ</span>
        <p>
          <strong>הגעות / סגירות / ממומן+אורגני / דיוור</strong> — מזוהו, לפי הגעות החודש (כמה מהמגיעות של החודש נסגרו
          ובכמה כסף). <strong>סה״כ ראפיד וירוקים</strong> — מדוח תוכניות הטיפול של ראפיד, לפי תקבולים; ירוקים = תוכניות
          שתכננה ספיר. <strong>ספה / שדרוגים / שונות</strong> = סה״כ פחות כל השאר. <strong>% קד״ב</strong> = ביצוע מול
          היעד היחסי לימי העבודה שעברו ({workDaysElapsed} מתוך {workDaysInMonth}). יעדים מקובץ &quot;יעדי סניפים&quot;.
          {asOf && <> נתונים עד {new Date(asOf).toLocaleDateString("he-IL")}.</>}
        </p>
      </div>

      {(!hasPlans || !hasTargets) && (
        <div className="missing-card">
          <div className="mc-text">
            <span className="mc-title">
              {!hasPlans ? "חסר דוח תוכניות טיפול לחודש הזה" : "חסרים יעדי סניפים לחודש הזה"}
            </span>
            <span className="mc-sub">
              {!hasPlans
                ? "העלו את הדוח בכפתור \"עדכון תוכניות טיפול\" למעלה — עד אז עמודות הכסף יהיו ריקות."
                : "היעדים נטענים מקובץ \"יעדי סניפים\" של אורטל."}
            </span>
          </div>
          <span className="missing-badge">⏳ חסר נתון</span>
        </div>
      )}

      <section className="totals-strip">
        <p className="section-label">סה״כ רשת</p>
        <div className="totals-grid">
          <div className="total-tile">
            <span className="tt-label">הגעות</span>
            <span className="tt-value">{formatNumber(network.arrivals)}</span>
          </div>
          <div className="total-tile">
            <span className="tt-label">סגירות מתוך הגעות החודש</span>
            <span className="tt-value">{formatNumber(network.closings)}</span>
            <span className="tt-sub">{pctText(network.arrivals > 0 ? network.closings / network.arrivals : null)} סגירה</span>
          </div>
          <div className="total-tile total-tile-money">
            <span className="tt-label">יעד רשתי</span>
            <span className="tt-value">{network.target > 0 ? formatCurrency(network.target) : "—"}</span>
          </div>
          <div className="total-tile total-tile-money">
            <span className="tt-label">ביצוע (תוכניות טיפול + מוצרים)</span>
            <span className="tt-value">{formatCurrency(Math.round(network.actual))}</span>
            <span className={`tt-sub orep-${paceStatus(networkPct) ?? "none"}`}>{pctText(networkPct)} קד״ב</span>
          </div>
          {network.target > 0 && remainingDays > 0 && (
            <div className="total-tile total-tile-money">
              <span className="tt-label">צריך ליום עבודה ({remainingDays} נותרו)</span>
              <span className="tt-value">
                {formatCurrency(Math.round(Math.max(0, network.target - network.actual) / remainingDays))}
              </span>
            </div>
          )}
        </div>
      </section>

      <div className="reps-filters">
        <div className="range-toggle" role="tablist" aria-label="סינון לפי סניף">
          <button type="button" className={branchFilter === "all" ? "active" : undefined} onClick={() => setBranchFilter("all")}>
            כל הסניפים
          </button>
          {branches.map((b) => (
            <button
              key={b.branch}
              type="button"
              className={branchFilter === b.branch ? "active" : undefined}
              onClick={() => setBranchFilter(b.branch)}
            >
              {BRANCH_LABELS[b.branch]}
            </button>
          ))}
        </div>
      </div>

      {shown.map((b) => (
        <BranchTable key={b.branch} report={b} remainingDays={remainingDays} />
      ))}

      {unassignedPlans > 0 && (
        <p className="channel-note">
          + {formatCurrency(Math.round(unassignedPlans))} בתוכניות טיפול בלי יועצת/סניף מזוהה — לא נכללים בסניפים.
        </p>
      )}
    </div>
  );
}

