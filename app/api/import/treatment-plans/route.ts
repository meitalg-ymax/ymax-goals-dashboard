import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { parseTreatmentPlansReport, applyTreatmentPlansImport } from "@/lib/imports/rapidTreatmentPlans";

// Backs the "עדכון תוכניות טיפול" upload button (cookie session via
// proxy.ts). Writes to the current month, replacing that month's snapshot.
export const maxDuration = 60;

function currentMonthStart(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "לא צורף קובץ" }, { status: 400 });
  }
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = parseTreatmentPlansReport(buffer);
    const result = await applyTreatmentPlansImport(createServiceClient(), currentMonthStart(), parsed.rows);
    return NextResponse.json({ status: "ok", ...result, skippedNotClosed: parsed.skippedNotClosed });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
