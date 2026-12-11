import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { createAuthRouter } from "./routes/auth.route.js";
export function createApp(deps) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", deps.config.TRUST_PROXY_HOPS);
  const origins = new Set([new URL(deps.config.FRONTEND_URL).origin, new URL(deps.config.GOOGLE_CALLBACK_URL).origin]);
  app.use(cors({ origin(origin, callback) { callback(null, !origin || origins.has(origin)); }, credentials: true,
    methods: ["GET", "POST", "OPTIONS"], allowedHeaders: ["Content-Type", "X-MES-Request"] }));
  app.use((req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    next();
  });
  app.use(express.json({ limit: "16kb" }));
  app.use(cookieParser());
  app.get("/health-check", (req, res) => res.json({ success: true, message: "MES auth backend is running", payload: {
    databaseConnected: mongoose.connection.readyState === 1, googleConfigured: deps.google.enabled, emailMode: deps.config.EMAIL_MODE,
  } }));
  app.use("/auth", createAuthRouter(deps));
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url)), { dotfiles: "deny" }));
  app.use((req, res) => res.status(404).json({ success: false, message: "Route not found.", payload: null }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let status = error.status || 500, message = error.message;
    if (error instanceof ZodError) { status = 400; message = error.issues.map(x => `${x.path.join(".")}: ${x.message}`).join("; "); }
    if (error.code === 11000) { status = 409; message = "Account, phone, or registration number already exists. Sign in or use different details."; }
    if (status >= 500) { console.error("Request failed:", error.name, "on", req.path); message = status === 503 ? "Service unavailable. Check database/email/Google configuration." : "Internal server error."; }
    res.status(status).json({ success: false, message, payload: null });
  });
  return app;
}
