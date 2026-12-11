import User from "../models/User.model.js";
import PasswordReset from "../models/PasswordReset.model.js";
import AuthSession from "../models/AuthSession.model.js";
import { hashPassword, comparePassword } from "../utils/password.js";
import { randomToken, equal, sha256, fail } from "../utils/security.js";
import { signToken } from "../config/jwt.js";
import { SESSION_MS, cookieOptions } from "../config/cookies.js";

export function publicUser(user) {
  return { _id: user._id.toString(), userId: user._id.toString(), name: user.name,
    personalEmail: user.personalEmail, userType: user.userType ?? null,
    phone: user.phone ?? null, regNumber: user.regNumber ?? null,
    isVerified: user.isVerified, profileCompleted: user.profileCompleted,
    googleLinked: Boolean(user.googleId) };
}
export function createAuthService(config, sendEmail) {
  async function loginCookie(user, res) {
    const tokenId = randomToken();
    await AuthSession.create({ tokenIdHash: sha256(tokenId), userId: user._id, expiresAt: new Date(Date.now() + SESSION_MS) });
    const token = signToken(user, tokenId, config);
    res.cookie("jwt", token, { ...cookieOptions(config), maxAge: SESSION_MS });
    return publicUser(user);
  }
  return {
    loginCookie,
    async register(input) {
      if (await User.exists({ personalEmail: input.personalEmail })) throw fail(409, "An account already exists. Sign in or reset its password.");
      if (await User.exists({ $or: [{ phone: input.phone }, ...(input.regNumber ? [{ regNumber: input.regNumber }] : [])] })) throw fail(409, "Phone or registration number is already registered.");
      const data = { ...input, password: await hashPassword(input.password), isVerified: true, profileCompleted: true };
      if (!data.regNumber) delete data.regNumber;
      try { return await User.create(data); }
      catch (error) { if (error.code === 11000) throw fail(409, "Email, phone, or registration number is already registered."); throw error; }
    },
    async passwordLogin(email, password) {
      const user = await User.findOne({ personalEmail: email }).select("+password +authVersion");
      const valid = await comparePassword(password, user?.password || dummyHash);
      if (!user || !user.password || !valid) throw fail(401, "Invalid email or password.");
      if (!user.isVerified) throw fail(403, "This account is not active. Contact support.");
      return user;
    },
    async forgot(email) {
      const user = await User.findOne({ personalEmail: email }).select("+password");
      // Always give the same response; Google-only/unknown users receive no reset link.
      if (!user?.password || !user.isVerified) return;
      const token = randomToken();
      const tokenHash = sha256(token);
      const expiresAt = new Date(Date.now() + 20 * 60000);
      // A new link invalidates every older outstanding link for this account.
      await PasswordReset.deleteMany({ userId: user._id });
      await PasswordReset.create({ tokenHash, userId: user._id, expiresAt });
      const url = new URL(config.FRONTEND_URL);
      url.searchParams.set("resetToken", token);
      try { await sendEmail(email, "Reset your MES password", `Use this one-time link within 20 minutes to set a new password:\n${url.href}\n\nIf you did not request this, ignore this message.`); }
      catch { await PasswordReset.deleteOne({ tokenHash }); throw fail(503, "Could not deliver the reset link. Please try again."); }
    },
    async reset(token, password) {
      const hashed = await hashPassword(password);
      const tokenHash = sha256(token);
      const reset = await PasswordReset.findOneAndDelete({ tokenHash, expiresAt: { $gt: new Date() } });
      if (!reset) throw fail(400, "Reset link is invalid, expired, or already used. Request a new one.");
      const user = await User.findOneAndUpdate({ _id: reset.userId, password: { $exists: true }, isVerified: true },
        { $set: { password: hashed }, $inc: { authVersion: 1 } }, { returnDocument: "after" });
      if (!user) throw fail(400, "Password reset unavailable for this account.");
      await Promise.all([AuthSession.deleteMany({ userId: user._id }), PasswordReset.deleteMany({ userId: user._id })]);
    },
    async googleUser(identity) {
      let user = await User.findOne({ googleId: identity.googleId }).select("+authVersion");
      if (user) return user;
      if (await User.exists({ personalEmail: identity.email })) throw fail(409, "An MES account already uses this email. Sign in with its password, then link Google.");
      try {
        return await User.create({ googleId: identity.googleId, personalEmail: identity.email, name: identity.name, isVerified: true, profileCompleted: false });
      } catch (error) {
        if (error.code === 11000) {
          user = await User.findOne({ googleId: identity.googleId }).select("+authVersion");
          if (user) return user;
          throw fail(409, "An account already uses this email. Sign in to that account before linking Google.");
        }
        throw error;
      }
    },
  };
}
const dummyHash = await hashPassword(randomToken());
