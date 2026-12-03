import crypto from "node:crypto";

/** True when the request carries the shared CRM secret (CRM_WEBHOOK_SECRET) as a Bearer token. */
export function isCrm(req: Request): boolean {
  const secret = process.env.CRM_WEBHOOK_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
