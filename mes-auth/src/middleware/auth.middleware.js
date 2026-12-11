import mongoose from "mongoose";
import User from "../models/User.model.js";
import AuthSession from "../models/AuthSession.model.js";
import { verifyToken } from "../config/jwt.js";
import { sha256, fail } from "../utils/security.js";
export function makeRequireAuth(config) {
  return async function requireAuth(req, res, next) {
    const token = req.cookies.jwt;
    if (!token) throw fail(401, "Please sign in.");
    let decoded;
    try { decoded = verifyToken(token, config); }
    catch { throw fail(401, "Invalid or expired login. Please sign in again."); }
    if (!mongoose.isValidObjectId(decoded.userId) || typeof decoded.jti !== "string" || !Number.isInteger(decoded.version)) throw fail(401, "Invalid login.");
    const [session, user] = await Promise.all([
      AuthSession.findOne({ tokenIdHash: sha256(decoded.jti), userId: decoded.userId, expiresAt: { $gt: new Date() } }),
      User.findById(decoded.userId).select("+authVersion"),
    ]);
    if (!session || !user || !user.isVerified || (user.authVersion ?? 0) !== decoded.version) throw fail(401, "Login is no longer valid. Please sign in again.");
    req.user = user;
    req.userId = user._id.toString(); // Same integration contract as last year.
    req.userType = user.userType; // Current database value, not an outdated JWT value.
    req.authSession = session;
    next();
  };
}
