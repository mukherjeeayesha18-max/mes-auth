import mongoose from "mongoose";
import { fail } from "../utils/security.js";
export function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) throw fail(503, "MongoDB is not connected. Fill MONGODB_URL in .env and restart.");
  next();
}
export function trustedWrite(config) {
  const allowed = new Set([new URL(config.FRONTEND_URL).origin, new URL(config.GOOGLE_CALLBACK_URL).origin]);
  return (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    // Custom header forces cross-origin browsers to preflight. Exact origin checking is also required.
    if (!allowed.has(req.get("origin")) || req.get("x-mes-request") !== "1") throw fail(403, "Request origin or CSRF header is invalid.");
    next();
  };
}
