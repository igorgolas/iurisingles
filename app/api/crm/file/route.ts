import { get } from "@vercel/blob";
import { getSql } from "@/lib/db";
import { isCrm } from "@/lib/crm-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Streams one uploaded document to the IJ Creditor CRM (server to server, shared secret).
// Only files that belong to a lead can be read.
export async function GET(req: Request): Promise<Response> {
  if (!isCrm(req)) return new Response("Unauthorized", { status: 401 });
  const pathname = new URL(req.url).searchParams.get("p");
  if (!pathname) return new Response("Missing file reference", { status: 400 });
  const owned = (await getSql()`SELECT 1 FROM leads WHERE files @> ${JSON.stringify([{ pathname }])}::jsonb LIMIT 1`) as unknown[];
  if (!owned.length) return new Response("File not found", { status: 404 });
  let result;
  try {
    result = await get(pathname, { access: "private" });
  } catch {
    return new Response("Unable to read file", { status: 502 });
  }
  if (!result || result.statusCode !== 200) return new Response("File not found", { status: 404 });
  return new Response(result.stream, {
    headers: { "Content-Type": result.blob.contentType || "application/octet-stream", "Cache-Control": "private, no-store" },
  });
}
