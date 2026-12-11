import nodemailer from "nodemailer";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
export function createMailer(config) {
  const transport = config.EMAIL_MODE === "smtp" ? nodemailer.createTransport({
    host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_SECURE === "true",
    auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
    connectionTimeout: 10000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true,
  }) : null;
  return async function sendEmail(email, subject, text) {
    if (!transport) {
      if (config.NODE_ENV === "production") throw new Error("Local mailbox is disabled in production.");
      const directory = path.resolve(".dev-mail");
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const file = path.join(directory, `${Date.now()}-${randomUUID()}.txt`);
      await writeFile(file, `DEVELOPMENT ONLY — no email sent\nTo: ${email}\nSubject: ${subject}\n\n${text}\n`, { mode: 0o600 });
      console.log("Development email saved under .dev-mail (not sent).");
      return;
    }
    await transport.sendMail({ from: config.EMAIL_FROM, to: email, subject, text });
  };
}
