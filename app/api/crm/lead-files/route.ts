import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { isCrm } from "@/lib/crm-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lists the documents uploaded with a lead, for the IJ Creditor CRM (server to server, shared secret).
export async function GET(req: Request): Promise<Response> {
  if (!isCrm(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("lead"));
  if (!id) return NextResponse.json({ error: "Missing lead" }, { status: 400 });
  const rows = (await getSql()`SELECT files FROM leads WHERE id = ${id}`) as Array<{ files: Array<{ pathname: string; name: string; size: number; type: string }> }>;
  const files = (rows[0]?.files || []).map((f) => ({ pathname: f.pathname, name: f.name, size: f.size, type: f.type }));
  return NextResponse.json({ files });
}
