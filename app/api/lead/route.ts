import { NextResponse } from "next/server";
import { notifyLead } from "@/lib/notify";
import { ensureSchema, getSql } from "@/lib/db";
import type { UploadedFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RATE_LIMIT_PER_HOUR = 5;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

export async function POST(req: Request): Promise<NextResponse> {
  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  // Honeypot: a hidden field that humans never fill. If it has a value, it's a bot.
  // Respond OK so the bot gets no signal, but process nothing.
  if (str(payload.company_website)) {
    return NextResponse.json({ ok: true });
  }

  const fwd = req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "";
  const ip = fwd.split(",")[0].trim() || null;
  const userAgent = req.headers.get("user-agent");

  const files: UploadedFile[] = Array.isArray(payload.files)
    ? (payload.files as UploadedFile[])
    : [];
  const fields: Record<string, unknown> = { ...payload };
  delete fields.files;
  delete fields.company_website;

  // 1) Persist + rate-limit (best-effort: never block the user on a DB error).
  let leadId: number | null = null;
  try {
    await ensureSchema();
    const sql = getSql();

    if (ip) {
      const rows = (await sql`
        SELECT count(*)::int AS c FROM leads
        WHERE ip = ${ip} AND created_at > now() - interval '1 hour'
      `) as Array<{ c: number }>;
      if (Number(rows[0]?.c ?? 0) >= RATE_LIMIT_PER_HOUR) {
        // Too many submissions from this IP in the last hour: drop silently.
        return NextResponse.json({ ok: true });
      }
    }

    const inserted = (await sql`INSERT INTO leads (variant, name, company, email, payload, files, ip, user_agent)
      VALUES (
        ${str(fields.variant)},
        ${str(fields.name)},
        ${str(fields.company)},
        ${str(fields.email)},
        ${JSON.stringify(fields)}::jsonb,
        ${JSON.stringify(files)}::jsonb,
        ${ip},
        ${userAgent}
      )
      RETURNING id`) as Array<{ id: number }>;
    leadId = inserted[0]?.id ?? null;
  } catch (error) {
    console.error("[lead] database error:", error);
  }

  // 1b) Send the enquiry to the internal CRM (best-effort, never blocks the user).
  await sendToCrm({ ...fields, lead_id: leadId, files, admin_url: `${new URL(req.url).origin}/admin`, received_at: new Date().toISOString() });

  // 2) Notify by email (best-effort).
  await notifyLead(fields, files, { ip, userAgent, origin: new URL(req.url).origin });

  return NextResponse.json({ ok: true });
}

/** Forwards the enquiry to the IJ Creditor CRM (CRM_WEBHOOK_URL + CRM_WEBHOOK_SECRET). */
async function sendToCrm(lead: Record<string, unknown>) {
  const url = process.env.CRM_WEBHOOK_URL;
  const secret = process.env.CRM_WEBHOOK_SECRET;
  if (!url || !secret) return;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(lead),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("[lead] CRM responded", res.status);
  } catch (error) {
    console.error("[lead] CRM error:", error);
  }
}
