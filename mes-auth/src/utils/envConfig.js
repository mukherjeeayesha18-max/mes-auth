import "dotenv/config";
import { z } from "zod";
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  FRONTEND_URL: z.string().url().default("http://localhost:8080"),
  MONGODB_URL: z.string().default(""),
  MONGODB_DB_NAME: z.string().regex(/^[A-Za-z0-9_-]+$/).default("mes_auth_dev"),
  JWT_SECRET: z.string().min(64),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GOOGLE_CALLBACK_URL: z.string().url().default("http://localhost:8080/auth/google/callback"),
  EMAIL_MODE: z.enum(["file", "smtp"]).default("file"),
  EMAIL_FROM: z.string().default("MES Auth <no-reply@example.com>"),
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z.enum(["true", "false"]).default("false"),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
});
export function readConfig(input = process.env) {
  const result = schema.safeParse(input);
  if (!result.success) {
    // Do not print configuration values or secrets.
    throw new Error(`Check .env fields: ${result.error.issues.map(x => x.path.join(".")).join(", ")}. Run npm run setup first.`);
  }
  const c = result.data;
  const front = new URL(c.FRONTEND_URL);
  if (front.username || front.password || front.search || front.hash) throw new Error("FRONTEND_URL must be a fixed page URL without credentials, query or fragment.");
  if (c.EMAIL_MODE === "smtp" && (!c.SMTP_HOST || !c.SMTP_USER || !c.SMTP_PASS)) throw new Error("Fill the SMTP settings.");
  if (c.NODE_ENV === "production") {
    if (!c.MONGODB_URL || c.EMAIL_MODE !== "smtp") throw new Error("Production requires MongoDB and SMTP.");
    if (front.protocol !== "https:" || !c.GOOGLE_CALLBACK_URL.startsWith("https://")) throw new Error("Production requires HTTPS URLs.");
  } else if (c.COOKIE_SAME_SITE === "none") throw new Error("Use lax cookies for HTTP local development.");
  return c;
}
