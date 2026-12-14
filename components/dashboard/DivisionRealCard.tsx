import type { DivisionMetrics, InvalidReason } from "@/lib/dashboard/getDashboardData";
import { formatCurrency, formatNumber } from "@/lib/metrics/format";
import { calcLeadsKadav, calcWorkdayKadav } from "@/lib/metrics/pacing";
import { StageBlock, MoneyOutcome } from "@/components/dashboard/KadavRow";
import { FunnelShape } from "@/components/dashboard/FunnelShape";
import type { WhiteBreakdownRow } from "@/lib/imports/rapidWhite";

function pct(numerator: number, denominator: number): string {
  if (denominator <= 0) return "—";
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

export function DivisionRealCard({
  metrics,
  reasons,
  asOf,
  targets,
  rapidActuals,
  spaUpgradesActual,
  referralsActual,
  whiteBreakdown,
  whiteHairSplit = false,
  daysElapsed,
  daysInMonth,
  workDaysElapsed,
  workDaysInMonth,
}: {
  metrics: DivisionMetrics;
  reasons: InvalidReason[];
  asOf: string | null;
  targets: Record<string, number>;
  rapidActuals: Record<string, number>;
  spaUpgradesActual: number;
  referralsActual?: number | null;
  whiteBreakdown?: WhiteBreakdownRow[] | null;
  whiteHairSplit?: boolean;
  daysElapsed: number;
  daysInMonth: number;
  workDaysElapsed: number;
  workDaysInMonth: number;
}) {
  const leadsFO = metrics.leads_funded + metrics.leads_organic;
  const arrivalsFO = metrics.arrivals_funded_organic;
  const closingsFO = metrics.closings_funded_organic;
  const revenueFO = metrics.revenue_funded_organic;
  const avgDealFOActual = closingsFO > 0 ? revenueFO / closingsFO : 0;

  const leadsMail = metrics.leads_mailing;
  const arrivalsMail = metrics.arrivals_mailing;
  const closingsMail = metrics.closings_mailing;
  const revenueMail = metrics.revenue_mailing;
  const avgDealMailActual = closingsMail > 0 ? revenueMail / closingsMail : 0;

  const targetLeadsFO = targets.leads_funded + targets.leads_organic;
  const leadsFOKadav = calcLeadsKadav(leadsFO, targetLeadsFO || undefined, daysElapsed, daysInMonth);
  // תיאומים has no row in the targets workbook -- no target to compare
  // against, just the paced קד"ב projection, same as every other target-less
  // metric in this dashboard.
  const coordinationsFOKadav = calcWorkdayKadav(metrics.coordinations_funded_organic, undefined, workDaysElapsed, workDaysInMonth);
  const arrivalsFOKadav = calcWorkdayKadav(arrivalsFO, targets.arrivals_funded_organic || undefined, workDaysElapsed, workDaysInMonth);
  const closingsFOKadav = calcWorkdayKadav(closingsFO, targets.closings_funded_organic || undefined, workDaysElapsed, workDaysInMonth);
  const revenueFOKadav = calcWorkdayKadav(revenueFO, targets.revenue_funded_organic || undefined, workDaysElapsed, workDaysInMonth);

  const leadsMailKadav = calcLeadsKadav(leadsMail, targets.leads_mailing || undefined, daysElapsed, daysInMonth);
  const coordinationsMailKadav = calcWorkdayKadav(metrics.coordinations_mailing, undefined, workDaysElapsed, workDaysInMonth);
  const arrivalsMailKadav = calcWorkdayKadav(arrivalsMail, targets.arrivals_mailing || undefined, workDaysElapsed, workDaysInMonth);
  const closingsMailKadav = calcWorkdayKadav(closingsMail, targets.closings_mailing || undefined, workDaysElapsed, workDaysInMonth);
  const revenueMailKadav = calcWorkdayKadav(revenueMail, targets.revenue_mailing || undefined, workDaysElapsed, workDaysInMonth);

  const totalLeads = leadsFO + leadsMail;
  const totalCoordinations = metrics.coordinations_funded_organic + metrics.coordinations_mailing;
  const coordinationsKadav = calcWorkdayKadav(totalCoordinations, undefined, workDaysElapsed, workDaysInMonth);
  const totalArrivals = arrivalsFO + arrivalsMail;
  const totalClosings = closingsFO + closingsMail;
  const totalRevenueCRM = revenueFO + revenueMail;

  const targetLeads = targetLeadsFO + targets.leads_mailing;
  const leadsKadav = calcLeadsKadav(totalLeads, targetLeads || undefined, daysElapsed, daysInMonth);

  const targetArrivals = targets.arrivals_funded_organic + targets.arrivals_mailing;
  const arrivalsKadav = calcWorkdayKadav(totalArrivals, targetArrivals || undefined, workDaysElapsed, workDaysInMonth);

  const targetClosings = targets.closings_funded_organic + targets.closings_mailing;
  const closingsKadav = calcWorkdayKadav(totalClosings, targetClosings || undefined, workDaysElapsed, workDaysInMonth);

  const targetRevenue = targets.revenue_funded_organic + targets.revenue_mailing;
  const revenueKadav = calcWorkdayKadav(totalRevenueCRM, targetRevenue || undefined, workDaysElapsed, workDaysInMonth);

  // ספה ושדרוגים actual is passed in already computed (Rapid's category total
  // for this division minus Zoho's revenue_funded_organic/mailing -- see
  // getDashboardData.ts for why the raw category total on its own double-counts).
  const spaActual = spaUpgradesActual;
  const spaKadav = calcWorkdayKadav(spaActual, targets.revenue_spa_upgrades || undefined, workDaysElapsed, workDaysInMonth);

  // ירוקים (referrals) has no division column of its own in Rapid -- only
  // passed in as a real actual for the one division Meital's own tracking
  // attributes it to (ymax); every other division gets `null` here and falls
  // back to the target-only placeholder. Excluded from totalMoneyActual below
  // either way -- "סה״כ כסף ראפיד" is explicitly the ex-referrals total.
  const hasReferralsActual = referralsActual != null;
  const referralsKadav = calcWorkdayKadav(
    referralsActual ?? 0,
    targets.revenue_referrals || undefined,
    workDaysElapsed,
    workDaysInMonth
  );

  const totalMoneyActual = totalRevenueCRM + spaActual;
  const totalMoneyTarget = targets.revenue_funded_organic + targets.revenue_mailing + targets.revenue_spa_upgrades;
  const totalMoneyKadav = calcWorkdayKadav(totalMoneyActual, totalMoneyTarget || undefined, workDaysElapsed, workDaysInMonth);

  const budgetTarget = targets.budget_funded;
  const budgetActual = rapidActuals.budget_funded ?? 0;
  const hasBudgetTarget = Boolean(budgetTarget);
  // Calendar-day pacing, same as budget_funded in DivisionDetailTable -- budget
  // accrues every calendar day, not just workdays.
  const budgetKadav = calcLeadsKadav(budgetActual, budgetTarget || undefined, daysElapsed, daysInMonth);

  const costPerLeadActual = metrics.leads_funded > 0 ? budgetActual / metrics.leads_funded : null;
  const costPerLeadTarget = targets.cost_per_lead_funded || null;

  return (
    <div className="real-card">
      <div className="real-head">
        <div className="real-title">
          <h2>נתונים אמיתיים מ-Zoho</h2>
          <span className="real-badge">✓ נתון חי</span>
        </div>
        {asOf && (
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
            1–{new Date(asOf).getUTCDate()} בחודש (עד אתמול)
          </span>
        )}
      </div>

      <div className="extra-revenue">
        <p className="section-label" style={{ margin: 0 }}>
          תקציב ועלות ליד
        </p>
        <StageBlock title={'קד"ב תקציב'} result={budgetKadav} isCurrency />
        {!hasBudgetTarget && (
          <p className="note-text" style={{ marginTop: -4 }}>
            אין עדיין יעד תקציב ממומן לחודש זה — הסכום שלמעלה הוא התקציב בפועל, בלי השוואה ליעד.
          </p>
        )}
        <div className="conv-table">
          <div className="conv-row">
            <span className="cv-label">מחיר לליד ממומן</span>
            <div className="cv-val">
              <span className="cv-num">{costPerLeadTarget ? formatCurrency(costPerLeadTarget) : "—"}</span>
              <span className="cv-tag">יעד</span>
            </div>
            <div className="cv-val">
              <span className="cv-num">{costPerLeadActual !== null ? formatCurrency(costPerLeadActual) : "—"}</span>
              <span className="cv-tag">בפועל</span>
            </div>
          </div>
        </div>
        <p className="note-text">תקציב בפועל אינו מסונכרן מ-Zoho, מוזן ישירות. מחיר לליד בפועל = תקציב בפועל ÷ לידים ממומן בפועל.</p>
      </div>

      <div className="funnel-stack">
        <p className="section-label">
          המשפך הכללי — כל הערוצים ביחד
        </p>
        <FunnelShape leads={totalLeads} arrivals={totalArrivals} closings={totalClosings} />
        <StageBlock title="לידים" result={leadsKadav} />
        <StageBlock title="תיאומים" note={`(${pct(totalCoordinations, totalLeads)} מהלידים)`} result={coordinationsKadav} />
        <MeetingsDue
          due={
            metrics.meetings_due_funded_organic === undefined
              ? undefined
              : metrics.meetings_due_funded_organic + (metrics.meetings_due_mailing ?? 0)
          }
          arrivals={totalArrivals}
        />
        <StageBlock title="הגעות" note={`(${pct(totalArrivals, totalLeads)} מהלידים)`} result={arrivalsKadav} />
        <StageBlock title="סגירות" note={`(${pct(totalClosings, totalArrivals)} מהמגיעות)`} result={closingsKadav} />
        <ClosingsSplit
          total={totalClosings}
          arrivals={totalArrivals}
          fromArrivals={
            metrics.closings_from_arrivals_funded_organic === undefined
              ? undefined
              : metrics.closings_from_arrivals_funded_organic + (metrics.closings_from_arrivals_mailing ?? 0)
          }
        />
        <MoneyOutcome
          title="כסף (CRM)"
          result={revenueKadav}
          avgDealActual={totalClosings > 0 ? totalRevenueCRM / totalClosings : 0}
          avgDealTarget={0}
        />
      </div>

      <div>
        <p className="section-label" style={{ marginBottom: 10 }}>
          אותו משפך, לפי ערוץ
        </p>
        <div className="subfunnels">
          <div className="subfunnel-panel">
            <p className="subfunnel-title">
              ממומן + אורגני
              <span className="sub">
                {formatNumber(metrics.leads_funded)} ממומן · {formatNumber(metrics.leads_organic)} אורגני
              </span>
            </p>
            <FunnelShape leads={leadsFO} arrivals={arrivalsFO} closings={closingsFO} />
            <StageBlock title="לידים" result={leadsFOKadav} />
            <StageBlock
              title="תיאומים"
              note={`(${pct(metrics.coordinations_funded_organic, leadsFO)} מהלידים)`}
              result={coordinationsFOKadav}
            />
            <p className="money-avg" style={{ margin: "-6px 0 0" }}>
              מתוך זה: {formatNumber(metrics.coordinations_funded)} ממומן · {formatNumber(metrics.coordinations_organic)} אורגני
            </p>
            <MeetingsDue due={metrics.meetings_due_funded_organic} arrivals={arrivalsFO} />
            <StageBlock title="הגעות" note={`(${pct(arrivalsFO, leadsFO)} מהלידים)`} result={arrivalsFOKadav} />
            <p className="money-avg" style={{ margin: "-6px 0 0" }}>
              מתוך זה: {formatNumber(metrics.arrivals_funded)} ממומן · {formatNumber(metrics.arrivals_organic)} אורגני
            </p>
            <StageBlock title="סגירות" note={`(${pct(closingsFO, arrivalsFO)} מהמגיעות)`} result={closingsFOKadav} />
            <p className="money-avg" style={{ margin: "-6px 0 0" }}>
              מתוך זה: {formatNumber(metrics.closings_funded)} ממומן · {formatNumber(metrics.closings_organic)} אורגני
            </p>
            <ClosingsSplit
              total={closingsFO}
              arrivals={arrivalsFO}
              fromArrivals={metrics.closings_from_arrivals_funded_organic}
            />
            <MoneyOutcome
              title="כסף"
              result={revenueFOKadav}
              avgDealActual={avgDealFOActual}
              avgDealTarget={targets.avg_deal_value_funded_organic ?? 0}
              breakdown={`${formatCurrency(metrics.revenue_funded)} ממומן · ${formatCurrency(metrics.revenue_organic)} אורגני`}
            />
          </div>
          <div className="subfunnel-panel">
            <p className="subfunnel-title">
              דיוור
              <span className="sub">ערוץ שני, נפרד מהממומן</span>
            </p>
            <FunnelShape leads={leadsMail} arrivals={arrivalsMail} closings={closingsMail} />
            <StageBlock title="לידים" result={leadsMailKadav} />
            <StageBlock
              title="תיאומים"
              note={`(${pct(metrics.coordinations_mailing, leadsMail)} מהלידים)`}
              result={coordinationsMailKadav}
            />
            <MeetingsDue due={metrics.meetings_due_mailing} arrivals={arrivalsMail} />
            <StageBlock title="הגעות" note={`(${pct(arrivalsMail, leadsMail)} מהלידים)`} result={arrivalsMailKadav} />
            <StageBlock title="סגירות" note={`(${pct(closingsMail, arrivalsMail)} מהמגיעות)`} result={closingsMailKadav} />
            <ClosingsSplit total={closingsMail} arrivals={arrivalsMail} fromArrivals={metrics.closings_from_arrivals_mailing} />
            <MoneyOutcome
              title="כסף"
              result={revenueMailKadav}
              avgDealActual={avgDealMailActual}
              avgDealTarget={targets.avg_deal_value_mailing ?? 0}
            />
          </div>
        </div>
      </div>

      {whiteHairSplit && (
        <WhiteHairSplit
          metrics={metrics}
          totalCoordinations={totalCoordinations}
          totalArrivals={totalArrivals}
          totalClosings={totalClosings}
          totalRevenue={totalRevenueCRM}
          workDaysElapsed={workDaysElapsed}
          workDaysInMonth={workDaysInMonth}
        />
      )}

      <div className="extra-revenue">
        <p className="section-label" style={{ margin: 0 }}>
          הכנסות נוספות
        </p>
        <div className="extra-grid">
          <div className="extra-tile">
            <span className="et-label">ספה ושדרוגים</span>
            <span className="et-value" style={{ color: spaKadav.status === "good" ? "var(--good)" : "var(--ink)" }}>
              {formatCurrency(spaActual)}
            </span>
            <div className="mini-stat-row">
              <div className="mini-stat">
                <div className="ms-label">יעד</div>
                <div className="ms-val">{formatCurrency(targets.revenue_spa_upgrades ?? 0)}</div>
              </div>
              <div className="mini-stat">
                <div className="ms-label">קד״ב</div>
                <div className="ms-val">{formatCurrency(spaKadav.kadav)}</div>
              </div>
              <div className={`mini-stat pct ${spaKadav.status ?? ""}`}>
                <div className="ms-label">אחוז</div>
                <div className="ms-val">{spaKadav.pct !== null ? `${Math.round(spaKadav.pct)}%` : "—"}</div>
              </div>
            </div>
          </div>
          <div className="extra-tile">
            <span className="et-label">ירוקים (הפניות)</span>
            {hasReferralsActual ? (
              <>
                <span className="et-value" style={{ color: referralsKadav.status === "good" ? "var(--good)" : "var(--ink)" }}>
                  {formatCurrency(referralsActual!)}
                </span>
                <div className="mini-stat-row">
                  <div className="mini-stat">
                    <div className="ms-label">יעד</div>
                    <div className="ms-val">{formatCurrency(targets.revenue_referrals ?? 0)}</div>
                  </div>
                  <div className="mini-stat">
                    <div className="ms-label">קד״ב</div>
                    <div className="ms-val">{formatCurrency(referralsKadav.kadav)}</div>
                  </div>
                  <div className={`mini-stat pct ${referralsKadav.status ?? ""}`}>
                    <div className="ms-label">אחוז</div>
                    <div className="ms-val">{referralsKadav.pct !== null ? `${Math.round(referralsKadav.pct)}%` : "—"}</div>
                  </div>
                </div>
                <span className="et-note">מדווח כלל-חברתי בראפיד, משויך במלואו לחטיבה זו</span>
              </>
            ) : (
              <>
                <span className="et-value">{formatCurrency(targets.revenue_referrals ?? 0)}</span>
                <span className="et-note">יעד בלבד — מדווח כלל-חברתי, לא מחולק לפי חטיבה (ר&apos; מבט כללי)</span>
              </>
            )}
          </div>
          <div className="extra-tile total">
            <span className="et-label">סה״כ כסף (החטיבה, ללא ירוקים)</span>
            <span className="et-value">{formatCurrency(totalMoneyActual)}</span>
            <div className="mini-stat-row">
              <div className="mini-stat">
                <div className="ms-label">יעד</div>
                <div className="ms-val">{formatCurrency(totalMoneyTarget)}</div>
              </div>
              <div className="mini-stat">
                <div className="ms-label">קד״ב</div>
                <div className="ms-val">{formatCurrency(totalMoneyKadav.kadav)}</div>
              </div>
              <div className={`mini-stat pct ${totalMoneyKadav.status ?? ""}`}>
                <div className="ms-label">אחוז</div>
                <div className="ms-val">{totalMoneyKadav.pct !== null ? `${Math.round(totalMoneyKadav.pct)}%` : "—"}</div>
              </div>
            </div>
          </div>
        </div>
        {whiteBreakdown && <WhiteTile rows={whiteBreakdown} />}
      </div>

      <div>
        <p className="section-label" style={{ marginBottom: 8 }}>
          לידים לא תקינים (ממומן בלבד)
        </p>
        {metrics.leads_funded === 0 ? (
          <div className="missing-card">
            <div className="mc-text">
              <span className="mc-title">חסר נתון — אין לידים ממומן</span>
              <span className="mc-sub">לחטיבה זו אין כרגע לידים ממומן, ולכן אין על מה לחשב.</span>
            </div>
            <span className="missing-badge">⏳ חסר נתון</span>
          </div>
        ) : (
          <div className="invalid-tile">
            <div className="invalid-head-row">
              <span className="invalid-big">{formatNumber(metrics.invalid_leads_funded)}</span>
              <div className="invalid-pct-group">
                <span className="invalid-pct">
                  {((metrics.invalid_leads_funded / metrics.leads_funded) * 100).toFixed(1)}% מממומן
                </span>
                <span className="invalid-pct invalid-pct-total">
                  {(
                    (metrics.invalid_leads_funded /
                      (metrics.leads_funded + metrics.leads_organic + metrics.leads_mailing)) *
                    100
                  ).toFixed(1)}
                  % מסה&quot;כ
                </span>
              </div>
            </div>
            <div className="invalid-of">
              מתוך {formatNumber(metrics.leads_funded)} ממומן · מתוך{" "}
              {formatNumber(metrics.leads_funded + metrics.leads_organic + metrics.leads_mailing)} סה&quot;כ לידים
              (ממומן + אורגני + דיוור)
            </div>
            {reasons.length > 0 && (
              <div className="reason-list">
                {reasons.map((r) => (
                  <div className="reason-row" key={r.reason}>
                    <span>{r.reason}</span>
                    <span className="rv">{r.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <p className="real-note">
        <strong style={{ color: "var(--ink)" }}>לידים:</strong> לפי מקור ליד (מכיל &quot;marketism&quot; = ממומן,
        חוץ מ-&quot;ig_linktree&quot; שנחשב אורגני). <strong style={{ color: "var(--ink)" }}>לא תקינים:</strong> שדה
        &quot;מעקב פניה&quot;, ממומן בלבד. <strong style={{ color: "var(--ink)" }}>הגעות:</strong> שדה &quot;זמן
        פגישת ייעוץ&quot;. <strong style={{ color: "var(--ink)" }}>סגירות והכנסות:</strong> שדה &quot;תאריך
        יעוץ/עסקה&quot;, סטטוס ליד = נסגרה עסקה. <strong style={{ color: "var(--ink)" }}>ירוקים (הפניות):</strong> מדווח
        כלל-חברתי בלבד, לא מחולק לפי חטיבה — ר&apos; מבט כללי. מתעדכן אוטומטית כל יום.
      </p>
    </div>
  );
}

// Under each תיאומים stage: the stage's number is appointments BOOKED this
// month (field91, the meeting itself may be in the future); this adds the
// meetings that were DUE so far by consultation time (field13, 1st to
// yesterday, any status) and how many of them arrived.
function MeetingsDue({ due, arrivals }: { due: number | undefined; arrivals: number }) {
  if (due === undefined) return null;
  return (
    <p className="money-avg" style={{ margin: "-6px 0 0" }}>
      התיאומים למעלה = מה שנקבע ביומן החודש (גם פגישות עתידיות) · לפי זמן פגישת ייעוץ עד אתמול: {formatNumber(due)} (
      {pct(arrivals, due)} הגיעו)
    </p>
  );
}

// Under each סגירות stage: the stage's number is all closings this month
// (deal date in the month, even if the lead / arrival is from an earlier
// month); this adds how many of THIS month's arrivals closed, and the rest.
function ClosingsSplit({
  total,
  arrivals,
  fromArrivals,
}: {
  total: number;
  arrivals: number;
  fromArrivals: number | undefined;
}) {
  if (fromArrivals === undefined) return null;
  return (
    <p className="money-avg" style={{ margin: "-6px 0 0" }}>
      סה״כ סגירות החודש: {formatNumber(total)} · מתוך הגעות החודש: {formatNumber(fromArrivals)} (
      {pct(fromArrivals, arrivals)} מהמגיעות) · מהגעות/לידים מחודש קודם: {formatNumber(Math.max(0, total - fromArrivals))}
    </p>
  );
}

const WHITE_LABELS: Record<WhiteBreakdownRow["channel"], string> = {
  paid: "מלידים ממומן",
  organic: "מלידים אורגני",
  mailing: "מדיוור",
  spa: "ספה ושדרוגים",
};

// YMAX PRO WHITE -- already inside this division's money (Rapid category ->
// ymax); this only shows where it came from. Buyers matched by phone to a
// Zoho ymax lead closed this month take that lead's channel (that money is
// part of the funnel revenue above); the rest is part of ספה ושדרוגים.
function WhiteTile({ rows }: { rows: WhiteBreakdownRow[] }) {
  const total = rows.reduce((sum, r) => sum + r.amount, 0);
  const customers = rows.reduce((sum, r) => sum + r.customers, 0);
  if (rows.length === 0) {
    return (
      <div className="extra-tile">
        <span className="et-label">YMAX PRO WHITE (לבן) — מתוך הכסף של החטיבה</span>
        <span className="et-value">—</span>
        <span className="et-note">
          עדיין אין נתוני WHITE לחודש הזה. מתעדכן אוטומטית מדו״ח המכירות היומי של ראפיד (בתחילת חודש — מה-2 בחודש)
        </span>
      </div>
    );
  }
  return (
    <div className="extra-tile">
      <span className="et-label">YMAX PRO WHITE (לבן) — מתוך הכסף של החטיבה</span>
      <span className="et-value">{formatCurrency(total)}</span>
      <div className="mini-stat-row">
        {rows
          .filter((r) => r.customers > 0 || r.channel !== "mailing")
          .map((r) => (
            <div className="mini-stat" key={r.channel}>
              <div className="ms-label">{WHITE_LABELS[r.channel]}</div>
              <div className="ms-val">{formatCurrency(r.amount)}</div>
              <div className="ms-label">{formatNumber(r.customers)} לקוחות</div>
            </div>
          ))}
      </div>
      <span className="et-note">
        {formatNumber(customers)} לקוחות. הצלבה לפי טלפון בין דו״ח ראפיד היומי ללידים שנסגרו החודש ב-Zoho (TYPE ymax); מי
        שלא נמצאה כסגירה מליד נספרת בספה ושדרוגים
      </span>
    </div>
  );
}

// YMAX only: same funnel from the תיאומים stage on, split by white hair
// (field36 "שיער לבן", marked by the coordinator) vs. everything else.
// No leads stage -- white hair isn't known until the coordination call.
function WhiteHairSplit({
  metrics,
  totalCoordinations,
  totalArrivals,
  totalClosings,
  totalRevenue,
  workDaysElapsed,
  workDaysInMonth,
}: {
  metrics: DivisionMetrics;
  totalCoordinations: number;
  totalArrivals: number;
  totalClosings: number;
  totalRevenue: number;
  workDaysElapsed: number;
  workDaysInMonth: number;
}) {
  // By WHITE purchases in Rapid + coordinator mark, paid + organic only (see
  // rapidWhite.ts). Older months without it fall back to the field36 mark.
  const byRapid = metrics.white_rapid_closings !== undefined;
  const white = byRapid
    ? {
        coordinations: metrics.white_rapid_coordinations ?? 0,
        arrivals: metrics.white_rapid_arrivals ?? 0,
        closings: metrics.white_rapid_closings ?? 0,
        revenue: metrics.white_rapid_revenue ?? 0,
      }
    : {
        coordinations: metrics.coordinations_white,
        arrivals: metrics.arrivals_white,
        closings: metrics.closings_white,
        revenue: metrics.revenue_white,
      };
  const general = {
    coordinations: Math.max(0, totalCoordinations - white.coordinations),
    arrivals: Math.max(0, totalArrivals - white.arrivals),
    closings: Math.max(0, totalClosings - white.closings),
    revenue: Math.max(0, totalRevenue - white.revenue),
  };
  const kadav = (v: number) => calcWorkdayKadav(v, undefined, workDaysElapsed, workDaysInMonth);

  const panel = (title: string, sub: string, v: typeof white) => (
    <div className="subfunnel-panel">
      <p className="subfunnel-title">
        {title}
        <span className="sub">{sub}</span>
      </p>
      <StageBlock title="תיאומים" note={`(${pct(v.coordinations, totalCoordinations)} מכלל התיאומים)`} result={kadav(v.coordinations)} />
      <StageBlock title="הגעות" note={`(${pct(v.arrivals, v.coordinations)} מהתיאומים)`} result={kadav(v.arrivals)} />
      <StageBlock title="סגירות" note={`(${pct(v.closings, v.arrivals)} מהמגיעות)`} result={kadav(v.closings)} />
      <MoneyOutcome
        title="כסף"
        result={kadav(v.revenue)}
        avgDealActual={v.closings > 0 ? v.revenue / v.closings : 0}
        avgDealTarget={0}
      />
    </div>
  );

  return (
    <div>
      <p className="section-label" style={{ marginBottom: 10 }}>
        שיער לבן מול כללי — מהשלב של תיאומים
      </p>
      <div className="subfunnels">
        {panel(
          "שיער לבן",
          byRapid
            ? "ממומן + אורגני: קונות YMAX PRO WHITE בראפיד (לפי טלפון) + לידים שהמתאמת סימנה שיער לבן. כסף = WHITE בראפיד"
            : "סומן ע״י המתאמת (סיבות אי התאמה)",
          white
        )}
        {panel("כללי", "כל השאר", general)}
      </div>
    </div>
  );
}
