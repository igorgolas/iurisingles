import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { isCrm } from "@/lib/crm-auth";
import { notifyLead } from "@/lib/notify";
import type { UploadedFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Re-sends the "New website enquiry" email (with its documents) for a lead, on request from the IJ Creditor CRM.
// ?lead=<id>, or ?email=<address> for the latest lead from that address.
export async function POST(req: Request): Promise<Response> {
  if (!isCrm(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const id = Number(sp.get("lead")) || 0;
  const email = (sp.get("email") || "").trim().toLowerCase();
  type Row = { payload: Record<string, unknown>; files: UploadedFile[]; ip: string | null; user_agent: string | null };
  const sql = getSql();
  let rows = id ? ((await sql`SELECT payload, files, ip, user_agent FROM leads WHERE id = ${id}`) as Row[]) : [];
  if (!rows.length && email) rows = (await sql`SELECT payload, files, ip, user_agent FROM leads WHERE lower(email) = ${email} ORDER BY id DESC LIMIT 1`) as Row[];
  const l = rows[0];
  if (!l) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const ok = await notifyLead(l.payload || {}, l.files || [], { ip: l.ip, userAgent: l.user_agent, origin: new URL(req.url).origin, resend: true });
  return NextResponse.json({ ok, files: (l.files || []).length }, { status: ok ? 200 : 502 });
}
