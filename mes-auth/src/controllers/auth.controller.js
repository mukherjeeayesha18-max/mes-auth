import User from "../models/User.model.js";
import AuthSession from "../models/AuthSession.model.js";
import OAuthAttempt from "../models/OAuthAttempt.model.js";
import { createAuthService, publicUser } from "../services/auth.service.js";
import { comparePassword } from "../utils/password.js";
import { registration, loginInput, emailInput, resetInput, linkInput } from "../utils/validation.js";
import { randomToken, sha256, fail } from "../utils/security.js";
import { cookieOptions, oauthCookieOptions } from "../config/cookies.js";

const ok = (res, message, payload = null, status = 200) => res.status(status).json({ success: true, message, payload });
export function createAuthController({ config, google, sendEmail }) {
  const service = createAuthService(config, sendEmail);
  async function startGoogle(req, res, mode) {
    if (!google.enabled) throw fail(503, "Fill GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.");
    if (mode === "link") {
      const { currentPassword } = linkInput.parse(req.body);
      const user = await User.findById(req.userId).select("+password");
      if (user.googleId) throw fail(409, "Google is already linked.");
      if (!user.password || !(await comparePassword(currentPassword, user.password))) throw fail(401, "Incorrect account password.");
    }
    const state = randomToken(), browser = randomToken(), nonce = randomToken();
    const { url, codeVerifier } = await google.start({ state, nonce });
    await OAuthAttempt.create({ stateHash: sha256(state), browserHash: sha256(browser), nonce, codeVerifier,
      mode, ...(mode === "link" ? { userId: req.userId, sessionHash: req.authSession.tokenIdHash } : {}),
      expiresAt: new Date(Date.now() + 10 * 60000),
    });
    res.cookie("mes_oauth", browser, { ...oauthCookieOptions(config), maxAge: 10 * 60000 });
    if (mode === "link") return ok(res, "Continue to Google.", { url });
    return res.redirect(url);
  }
  return {
    async register(req, res) {
      const user = await service.register(registration.parse(req.body));
      return ok(res, "Account created and signed in.", await service.loginCookie(user, res), 201);
    },
    async login(req, res) {
      const { email, password } = loginInput.parse(req.body);
      const user = await service.passwordLogin(email, password);
      return ok(res, "Signed in.", await service.loginCookie(user, res));
    },
    async forgotPassword(req, res) {
      const { email } = emailInput.parse(req.body);
      await service.forgot(email);
      return ok(res, "If a password account exists for this email, a reset link was sent.");
    },
    async resetPassword(req, res) {
      const { token, newPassword } = resetInput.parse(req.body);
      await service.reset(token, newPassword);
      res.clearCookie("jwt", cookieOptions(config));
      return ok(res, "Password changed. Sign in again; previous sessions are invalid.");
    },
    getMe(req, res) {
      return res.json({ success: true, message: "Current user.", payload: publicUser(req.user), data: publicUser(req.user) });
    },
    async logout(req, res) {
      await AuthSession.deleteOne({ _id: req.authSession._id });
      res.clearCookie("jwt", cookieOptions(config));
      return ok(res, "Signed out of this session.");
    },
    googleLogin: (req, res) => startGoogle(req, res, "login"),
    googleLink: (req, res) => startGoogle(req, res, "link"),
    async googleCallback(req, res) {
      // Never accept a return URL from the browser; only use our configured destination.
      const destination = new URL(config.FRONTEND_URL);
      try {
        const { state, code, error } = req.query;
        const browser = req.cookies.mes_oauth;
        if (typeof state !== "string" || state.length > 256 || typeof browser !== "string") throw fail(400, "Invalid OAuth state.");
        // Atomic consumption prevents replay and checks expiry even before MongoDB's TTL cleanup.
        const attempt = await OAuthAttempt.findOneAndDelete({ stateHash: sha256(state), browserHash: sha256(browser), expiresAt: { $gt: new Date() } });
        if (!attempt) throw fail(400, "Expired or invalid OAuth attempt.");
        if (error) { const cancelled = fail(400, "Google sign-in cancelled."); cancelled.cancelled = true; throw cancelled; }
        if (typeof code !== "string" || code.length > 4096) throw fail(400, "Missing OAuth code.");
        const identity = await google.verify({ code, codeVerifier: attempt.codeVerifier, nonce: attempt.nonce });
        let user;
        if (attempt.mode === "link") {
          // Require the very same login cookie/session that initiated linking.
          const { verifyToken } = await import("../config/jwt.js");
          let token;
          try { token = verifyToken(req.cookies.jwt, config); } catch { throw fail(401, "Sign in again before linking."); }
          if (typeof token.jti !== "string" || sha256(token.jti) !== attempt.sessionHash || token.userId !== attempt.userId.toString()) throw fail(401, "Login changed during linking.");
          const session = await AuthSession.exists({ tokenIdHash: attempt.sessionHash, userId: attempt.userId, expiresAt: { $gt: new Date() } });
          user = await User.findById(attempt.userId).select("+authVersion");
          if (!session || !user || !user.isVerified || token.version !== (user.authVersion ?? 0)) throw fail(401, "Login is no longer valid.");
          if (identity.email !== user.personalEmail) throw fail(409, "Choose the Google account with the same email as your MES account.");
          const linked = await User.findOneAndUpdate({ _id: user._id, googleId: { $exists: false } }, { $set: { googleId: identity.googleId } }, { new: true });
          if (!linked) throw fail(409, "Account already linked.");
          destination.searchParams.set("auth", "linked");
        } else {
          user = await service.googleUser(identity);
          await service.loginCookie(user, res);
          destination.searchParams.set("auth", "success");
        }
      } catch (error) {
        destination.searchParams.set("authError", error.cancelled ? "google_cancelled" : error.status === 409 || error.code === 11000 ? "account_link_required" : "google_failed");
      } finally {
        res.clearCookie("mes_oauth", oauthCookieOptions(config));
      }
      return res.redirect(destination.href);
    },
  };
}
