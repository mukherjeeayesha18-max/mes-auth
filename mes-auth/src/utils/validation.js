import { z } from "zod";
export const email = z.string().trim().toLowerCase().email().max(254);
export const password = z.string().min(12, "Use at least 12 characters.")
  .refine(value => Buffer.byteLength(value, "utf8") <= 72, "Use at most 72 UTF-8 bytes.");
const loginPassword = z.string().min(1).refine(value => Buffer.byteLength(value, "utf8") <= 72);
export const registration = z.object({
  name: z.string().trim().min(1).max(100),
  personalEmail: email,
  password,
  userType: z.enum(["MIT", "NON_MIT"]),
  phone: z.string().trim().regex(/^\+?[0-9]{7,15}$/, "Use 7–15 digits, optionally starting with +."),
  regNumber: z.string().trim().max(50).optional(),
}).strict().superRefine((data, ctx) => {
  if (data.userType === "MIT" && !data.regNumber) ctx.addIssue({ code: "custom", path: ["regNumber"], message: "Registration number is required for MIT." });
  if (data.userType === "NON_MIT" && data.regNumber) ctx.addIssue({ code: "custom", path: ["regNumber"], message: "Leave registration number empty for NON_MIT." });
});
export const loginInput = z.object({ email, password: loginPassword }).strict();
export const emailInput = z.object({ email }).strict();
export const resetInput = z.object({ token: z.string().min(32).max(256), newPassword: password }).strict();
export const linkInput = z.object({ currentPassword: loginPassword }).strict();
