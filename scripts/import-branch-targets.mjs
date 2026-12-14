// Imports a month's branch + consultant targets from Ortal's "יעדי סניפים"
// Google Sheet (downloaded as .xlsx) into branch_targets / consultant_targets.
//
// Usage: node scripts/import-branch-targets.mjs <file.xlsx> <YYYY-MM> [targetsTab] [dataTab]
//   targetsTab default: the tab whose name has "יעד" + "סניפים" + the month's Hebrew name
//   dataTab default:    "נתונים- לא לגעת בקובץ הזה" (split % per branch x domain)
//
// Targets tab layout (Dec 2026): a header row with מוצרים | הזרקות | שיער גוף |
// טכנולוגי+אקנה | ווימקס | יעד סניפי | סניף, one row per branch (+ "רשתי"),
// then consultant rows: <target> | <name> in the last two used columns.
// Consultant names there are first names -- matched here to the full name
// in Rapid ("צוות מכירות") and to the Zoho יועצת value; the branch comes from
// the Rapid sales by consultant (where most of her money is).
import fs from "fs";
import XLSX from "xlsx";
import { createClient } from "@supabase/supabase-js";

const [file, monthArg, targetsTabArg, dataTabArg] = process.argv.slice(2);
if (!file || !/^\d{4}-\d{2}$/.test(monthArg ?? "")) {
  console.error("usage: node scripts/import-branch-targets.mjs <file.xlsx> <YYYY-MM> [targetsTab] [dataTab]");
  process.exit(1);
}
const month = `${monthArg}-01`;
const HE_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const monthName = HE_MONTHS[Number(monthArg.slice(5)) - 1];

const env = Object.fromEntries(
  fs
    .readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")];
    })
);
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

const wb = XLSX.readFile(file);
const targetsTab =
  targetsTabArg ??
  wb.SheetNames.find((n) => n.includes("יעד") && n.includes("סניפים") && n.includes(monthName) && !n.includes("ביצוע"));
const dataTab = dataTabArg ?? wb.SheetNames.find((n) => n.startsWith("נתונים"));
if (!targetsTab) throw new Error(`No targets tab for ${monthName} in: ${wb.SheetNames.join(" | ")}`);
console.log("targets tab:", targetsTab, "| data tab:", dataTab);

const rowsOf = (tab) => XLSX.utils.sheet_to_json(wb.Sheets[tab], { header: 1, raw: true, defval: "" });
const clean = (v) => String(v ?? "").trim();

const BRANCH = (s) => {
  const t = clean(s).replace(/["״׳']/g, "");
  if (t.startsWith("ראשון") || t === "ראשלצ") return "rishon";
  if (t === "רג" || t.startsWith("רמת")) return "ramat_gan";
  if (t.startsWith("ירושלים")) return "jerusalem";
  if (t.startsWith("חיפה")) return "haifa";
  return null;
};
const DOMAIN = (s) => {
  const t = clean(s);
  if (/ymax|ווימקס|וואימקס/i.test(t)) return "ymax";
  if (t.includes("טכנולוג")) return "tech";
  if (t.includes("שיער גוף")) return "body";
  if (t.includes("דוקטור") || t.includes("הזרק")) return "doctor";
  if (t.includes("מוצר")) return "products";
  return null;
};

// ---- branch x domain targets ----
const tRows = rowsOf(targetsTab);
const headerIdx = tRows.findIndex((r) => r.some((v) => clean(v) === "סניף") && r.some((v) => clean(v).includes("יעד סניפי")));
if (headerIdx === -1) throw new Error("targets header row (סניף / יעד סניפי) not found");
const header = tRows[headerIdx].map(clean);
const branchCol = header.indexOf("סניף");
const domainCols = header.map((h, i) => ({ i, domain: DOMAIN(h) })).filter((c) => c.domain);
const targets = new Map(); // branch||domain -> target
let consultantRows = [];
for (const r of tRows.slice(headerIdx + 1)) {
  const branch = BRANCH(r[branchCol]);
  if (branch) {
    for (const c of domainCols) targets.set(`${branch}||${c.domain}`, Number(r[c.i]) || 0);
    continue;
  }
  // consultant row: a number followed by a name somewhere in the row
  const cells = r.map(clean);
  for (let i = 0; i < cells.length - 1; i++) {
    const n = Number(cells[i]);
    if (cells[i] !== "" && Number.isFinite(n) && n > 0 && cells[i + 1] && !Number.isFinite(Number(cells[i + 1]))) {
      if (!BRANCH(cells[i + 1]) && clean(cells[i + 1]) !== "רשתי") consultantRows.push({ name: cells[i + 1], target: n });
      break;
    }
  }
}

// ---- split % per branch x domain ("נתונים" tab) ----
const pct = new Map();
if (dataTab) {
  const dRows = rowsOf(dataTab);
  const hIdx = dRows.findIndex((r) => clean(r[0]) === "סניף" && clean(r[1]) === "תחום");
  if (hIdx !== -1) {
    const h = dRows[hIdx].map(clean);
    const col = (pred) => h.findIndex(pred);
    const cFO = col((x) => x.startsWith("%") && x.includes("ממומן"));
    const cMail = col((x) => x.startsWith("%") && x.includes("דיוור"));
    const cRef = col((x) => x.startsWith("%") && x.includes("ירוקים"));
    const cSpa = col((x) => x.startsWith("%") && x.includes("ספה"));
    const p = (v) => (clean(v) === "" ? null : Number(v));
    for (const r of dRows.slice(hIdx + 1)) {
      const branch = BRANCH(r[0]);
      const domain = DOMAIN(r[1]);
      if (!branch || !domain) continue;
      pct.set(`${branch}||${domain}`, { fo: p(r[cFO]), mail: p(r[cMail]), ref: p(r[cRef]), spa: p(r[cSpa]) });
    }
  }
}

const branchUpserts = [...targets].map(([key, target]) => {
  const [branch, domain] = key.split("||");
  const s = pct.get(key) ?? {};
  return {
    month,
    branch,
    domain,
    target,
    pct_funded_organic: s.fo ?? null,
    pct_mailing: s.mail ?? null,
    pct_referrals: s.ref ?? null,
    pct_spa: s.spa ?? null,
    updated_at: new Date().toISOString(),
  };
});

// ---- consultant name matching ----
const norm = (s) => clean(s).replace(/יי/g, "י").replace(/["׳']/g, "");
const first = (s) => norm(s).split(/\s+/)[0];
const { data: rapidReps } = await supabase.from("rapid_sales_by_branch_rep").select("branch, rep, amount").eq("month", month);
const { data: zohoReps } = await supabase.from("zoho_branch_rep_metrics").select("rep").eq("month", month);
const rapidNames = [...new Set((rapidReps ?? []).map((r) => r.rep))];
const zohoNames = [...new Set((zohoReps ?? []).map((r) => r.rep))];
const match = (name, pool) => {
  const n = norm(name);
  return (
    pool.find((p) => norm(p) === n) ??
    pool.find((p) => norm(p).startsWith(n + " ")) ??
    (n.includes(" ") ? null : pool.find((p) => first(p) === first(n))) ??
    pool.find((p) => n.startsWith(norm(p) + " ")) ??
    null
  );
};
const branchOfRapid = (rapidName) => {
  const rows = (rapidReps ?? []).filter((r) => r.rep === rapidName).sort((a, b) => b.amount - a.amount);
  return rows[0]?.branch ?? null;
};
const consultantUpserts = consultantRows.map(({ name, target }) => {
  const rapidName = match(name, rapidNames);
  const zohoName = match(name, zohoNames);
  return {
    month,
    name,
    rapid_name: rapidName,
    zoho_name: zohoName,
    branch: rapidName ? branchOfRapid(rapidName) : null,
    target,
    updated_at: new Date().toISOString(),
  };
});

console.table(branchUpserts.map(({ branch, domain, target, pct_funded_organic, pct_mailing, pct_referrals, pct_spa }) => ({ branch, domain, target, pct_funded_organic, pct_mailing, pct_referrals, pct_spa })));
console.table(consultantUpserts.map(({ name, rapid_name, zoho_name, branch, target }) => ({ name, rapid_name, zoho_name, branch, target })));

if (process.env.JSON_OUT) fs.writeFileSync(process.env.JSON_OUT, JSON.stringify({ branchUpserts, consultantUpserts }));
if (process.env.DRY_RUN) {
  console.log("DRY_RUN -- nothing written");
  process.exit(0);
}
const { error: e1 } = await supabase.from("branch_targets").upsert(branchUpserts, { onConflict: "month,branch,domain" });
if (e1) throw new Error(`branch_targets: ${e1.message}`);
const { error: e0 } = await supabase.from("consultant_targets").delete().eq("month", month);
if (e0) throw new Error(`consultant_targets clear: ${e0.message}`);
const { error: e2 } = await supabase.from("consultant_targets").insert(consultantUpserts);
if (e2) throw new Error(`consultant_targets: ${e2.message}`);
console.log(`written: ${branchUpserts.length} branch targets, ${consultantUpserts.length} consultant targets for ${month}`);
