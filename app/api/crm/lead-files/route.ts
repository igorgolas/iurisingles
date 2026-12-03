import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { isCrm } from "@/lib/crm-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lists the documents uploaded with a lead, for the IJ Creditor CRM (server to server, shared secret).
export async function GET(req: Request): Promise<Response> {
  if (!isCrm(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const id = Number(sp.get("lead")) || 0;
  const email = (sp.get("email") || "").trim().toLowerCase();
  if (!id && !email) return NextResponse.json({ error: "Missing lead" }, { status: 400 });
  type Row = { files: Array<{ pathname: string; name: string; size: number; type: string }> };
  const sql = getSql();
  // By lead id; if that lead is not found (or no id), all leads from the same email address.
  let rows = id ? ((await sql`SELECT files FROM leads WHERE id = ${id}`) as Row[]) : [];
  if (!rows.some((r) => r.files?.length) && email) rows = (await sql`SELECT files FROM leads WHERE lower(email) = ${email} ORDER BY id DESC LIMIT 20`) as Row[];
  const files = rows.flatMap((r) => r.files || []).map((f) => ({ pathname: f.pathname, name: f.name, size: f.size, type: f.type }));
  return NextResponse.json({ files });
}
