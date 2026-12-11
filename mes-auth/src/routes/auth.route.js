import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { createAuthController } from "../controllers/auth.controller.js";
import { makeRequireAuth } from "../middleware/auth.middleware.js";
import { requireDatabase, trustedWrite } from "../middleware/security.middleware.js";
export function createAuthRouter(deps) {
  const router = Router();
  const auth = createAuthController(deps);
  const requireAuth = makeRequireAuth(deps.config);
  const limit = rateLimit({ windowMs: 15 * 60000, limit: 40, standardHeaders: "draft-8", legacyHeaders: false,
    message: { success: false, message: "Too many authentication requests. Try again later.", payload: null } });
  router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.use(requireDatabase, trustedWrite(deps.config));
  router.post("/register", limit, auth.register);
  router.post("/login", limit, auth.login);
  router.post("/forgot-password", limit, auth.forgotPassword);
  router.post("/reset-password", limit, auth.resetPassword);
  router.get("/google", limit, auth.googleLogin);
  router.post("/google/link", limit, requireAuth, auth.googleLink);
  router.get("/google/callback", limit, auth.googleCallback);
  router.get("/me", requireAuth, auth.getMe);
  router.post("/logout", requireAuth, auth.logout);
  return router;
}
