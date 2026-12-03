import { get } from "@vercel/blob";
import type { UploadedFile } from "@/lib/uploads";

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

/** Sends the "New website enquiry" email (Resend) with the uploaded documents attached. Returns true when sent. */
export async function notifyLead(
  fields: Record<string, unknown>,
  files: UploadedFile[],
  meta: { ip: string | null; userAgent: string | null; origin: string; resend?: boolean },
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.CONTACT_TO_EMAIL;
  const from = process.env.CONTACT_FROM_EMAIL;
  if (!apiKey || !to || !from) return false;
  const lines = Object.entries(fields)
    .filter(([, v]) => str(v) !== null)
    .map(([k, v]) => `${k}: ${String(v)}`);
  if (files.length > 0) {
    lines.push("", `Documents attached (${files.length}):`);
    for (const f of files) lines.push(`- ${f.name} (${Math.round(f.size / 1024)} KB)`);
    lines.push("", "The documents are attached to this email (confidential). They can also be opened from the admin panel.");
  }
  lines.push("", "—", `Sender IP: ${meta.ip ?? "unknown"}`, `Browser: ${meta.userAgent ?? "unknown"}`);
  lines.push("", `Admin panel: ${meta.origin}/admin`);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to,
        subject: `${meta.resend ? "[Resent] " : ""}New website enquiry (${str(fields.variant) ?? "contact"})`,
        text: lines.join("\n"),
        attachments: await emailAttachments(files),
      }),
    });
    if (!res.ok) console.error("[lead] email responded", res.status, await res.text().catch(() => ""));
    return res.ok;
  } catch (error) {
    console.error("[lead] email error:", error);
    return false;
  }
}

/** Reads the uploaded documents from the private Blob store to attach them (max ~30 MB in total). */
async function emailAttachments(files: UploadedFile[]): Promise<Array<{ filename: string; content: string }> | undefined> {
  const out: Array<{ filename: string; content: string }> = [];
  let total = 0;
  for (const f of files) {
    if (!f.pathname || total + (f.size || 0) > 30 * 1024 * 1024) continue;
    try {
      const r = await get(f.pathname, { access: "private" });
      if (!r || r.statusCode !== 200) continue;
      const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
      total += buf.length;
      out.push({ filename: f.name || "document", content: buf.toString("base64") });
    } catch (error) {
      console.error("[lead] attachment error:", f.pathname, error);
    }
  }
  return out.length ? out : undefined;
}
