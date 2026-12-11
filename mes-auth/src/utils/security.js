import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = value => createHash("sha256").update(value).digest("hex");
export function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}
