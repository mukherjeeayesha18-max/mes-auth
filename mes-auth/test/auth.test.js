import { test, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import jwt from "jsonwebtoken";
import { createApp } from "../src/server.js";
import User from "../src/models/User.model.js";
import PasswordReset from "../src/models/PasswordReset.model.js";
import Session from "../src/models/AuthSession.model.js";
import Attempt from "../src/models/OAuthAttempt.model.js";
import { comparePassword } from "../src/utils/password.js";
import { readConfig } from "../src/utils/envConfig.js";
import { createGoogleService } from "../src/services/google.service.js";
import { OAuth2Client } from "google-auth-library";

const config = { NODE_ENV: "test", FRONTEND_URL: "http://localhost:8080/", GOOGLE_CALLBACK_URL: "http://localhost:8080/auth/google/callback",
  GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "test-client-secret", JWT_SECRET: "a".repeat(64),
  COOKIE_SAME_SITE: "lax", TRUST_PROXY_HOPS: 0, EMAIL_MODE: "file" };
const input = { name: "Test Person", personalEmail: "test@example.com", password: "TestPassword123!", userType: "MIT", phone: "9876543210", regNumber: "REG-1" };
let db, server, base, emails, identity, googleFailure;
before(async () => {
  db = await MongoMemoryServer.create({ instance: { args: ["--setParameter", "diagnosticDataCollectionEnabled=false", ...(process.platform === "win32" ? [] : ["--nounixsocket"])] } });
  await mongoose.connect(db.getUri(), { dbName: "auth_test" });
  for (const m of [User, PasswordReset, Session, Attempt]) await m.init();
});
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); });
beforeEach(async () => {
  for (const m of [User, PasswordReset, Session, Attempt]) await m.deleteMany({});
  emails = []; googleFailure = false;
  identity = { googleId: "google-test-id", email: "google@example.com", name: "Google Test" };
  const google = { enabled: true,
    async start({ state, nonce }) { return { url: `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&nonce=${nonce}`, codeVerifier: "test-verifier" }; },
    async verify({ code, codeVerifier, nonce }) {
      assert.equal(code, "test-code"); assert.equal(codeVerifier, "test-verifier"); assert.ok(nonce);
      if (googleFailure) throw new Error("mock verification failure");
      return identity;
    },
  };
  const app = createApp({ config, google, sendEmail: async (email, subject, text) => emails.push({ email, subject, text }) });
  server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterEach(async () => { if (server) await new Promise(resolve => server.close(resolve)); });
async function request(path, body, cookie, options = {}) {
  return fetch(base + path, { method: body === undefined ? "GET" : "POST", redirect: "manual",
    headers: { ...(body === undefined ? {} : { Origin: "http://localhost:8080", "Content-Type": "application/json", "X-MES-Request": "1" }), ...(cookie ? { Cookie: cookie } : {}), ...options.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function cookie(response, name = "jwt") { return response.headers.getSetCookie().find(s => s.startsWith(name + "="))?.split(";")[0]; }
async function signup() {
  const response = await request("/auth/register", input);
  assert.equal(response.status, 201);
  return { response, cookie: cookie(response) };
}
async function googleStart(session, body) {
  const response = session ? await request("/auth/google/link", body, session) : await request("/auth/google");
  const url = session ? (await response.json()).payload.url : response.headers.get("location");
  return { response, state: url ? new URL(url).searchParams.get("state") : null, browser: cookie(response, "mes_oauth") };
}
async function callback(start, session) {
  return request(`/auth/google/callback?state=${start.state}&code=test-code`, undefined, [start.browser, session].filter(Boolean).join("; "));
}

test("health endpoint reports database state", async () => { const r = await request("/health-check"); assert.equal(r.status, 200); assert.equal((await r.json()).payload.databaseConnected, true); });
test("registration immediately hashes credentials and sets HttpOnly cookie", async () => {
  const { response, cookie: session } = await signup();
  assert.match(response.headers.get("set-cookie"), /HttpOnly/); assert.match(response.headers.get("set-cookie"), /SameSite=Lax/);
  const u = await User.findOne().select("+password"); assert.notEqual(u.password, input.password); assert.ok(await comparePassword(input.password, u.password));
  assert.equal(await PasswordReset.countDocuments(), 0);
  const me = await request("/auth/me", undefined, session); const data = await me.json();
  assert.equal(me.status, 200); assert.equal(data.payload.personalEmail, input.personalEmail); assert.equal(data.payload.password, undefined); assert.equal(data.payload.authVersion, undefined);
});
test("password login works and returns no token in JSON", async () => {
  await signup(); const r = await request("/auth/login", { email: input.personalEmail, password: input.password });
  assert.equal(r.status, 200); assert.ok(cookie(r)); const text = await r.text(); assert.ok(!text.includes('"token"')); assert.ok(!text.includes(input.password));
});
test("wrong password and unknown account both get 401", async () => {
  await signup();
  for (const email of [input.personalEmail, "unknown@example.com"]) assert.equal((await request("/auth/login", { email, password: "IncorrectPassword123" })).status, 401);
});
test("registration rejects injected privileged fields and missing MIT number", async () => {
  assert.equal((await request("/auth/register", { ...input, role: "ADMIN" })).status, 400);
  assert.equal((await request("/auth/register", { ...input, regNumber: "" })).status, 400);
});
test("unknown/malformed sessions are rejected", async () => {
  assert.equal((await request("/auth/me")).status, 401);
  assert.equal((await request("/auth/me", undefined, "jwt=forged")).status, 401);
});
test("session expiry is checked, not only cookie lifetime", async () => {
  const { cookie: c } = await signup();
  await Session.updateMany({}, { expiresAt: new Date(Date.now() - 1) });
  assert.equal((await request("/auth/me", undefined, c)).status, 401);
});
test("deleted users cannot authenticate", async () => {
  const { cookie: c } = await signup(); await User.deleteMany({}); assert.equal((await request("/auth/me", undefined, c)).status, 401);
});
test("JWT with expired signature lifetime fails", async () => {
  const { cookie: c } = await signup();
  const payload = jwt.decode(c.slice(4)); delete payload.iat; delete payload.exp;
  const expired = jwt.sign(payload, config.JWT_SECRET, { algorithm: "HS256", expiresIn: -1 });
  assert.equal((await request("/auth/me", undefined, `jwt=${expired}`)).status, 401);
});
test("logout revokes current session even if copied cookie is replayed", async () => {
  const { cookie: c } = await signup(); assert.equal((await request("/auth/logout", {}, c)).status, 200);
  assert.equal((await request("/auth/me", undefined, c)).status, 401);
  assert.equal((await request("/auth/logout", undefined, c)).status, 404);
});
test("mutations reject foreign origins and missing custom header", async () => {
  assert.equal((await request("/auth/register", input, null, { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await request("/auth/register", input, null, { headers: { "X-MES-Request": "" } })).status, 403);
  assert.equal(await PasswordReset.countDocuments(), 0);
});
test("password reset link is single-use and invalidates existing sessions", async () => {
  const { cookie: c } = await signup(); await request("/auth/forgot-password", { email: input.personalEmail });
  assert.equal(emails.length, 1);
  const link = emails.at(-1).text.match(/http[^\s]+/)[0];
  const token = new URL(link).searchParams.get("resetToken");
  assert.ok(token);
  assert.notEqual((await PasswordReset.findOne()).tokenHash, token);
  assert.equal((await request("/auth/reset-password", { token, newPassword: "NewPassword12345!" })).status, 200);
  assert.equal((await request("/auth/reset-password", { token, newPassword: "ThirdPassword12345!" })).status, 400);
  assert.equal((await request("/auth/me", undefined, c)).status, 401);
  assert.equal((await request("/auth/login", { email: input.personalEmail, password: input.password })).status, 401);
  assert.equal((await request("/auth/login", { email: input.personalEmail, password: "NewPassword12345!" })).status, 200);
});
test("unknown password-reset request returns generic response without email", async () => {
  const r = await request("/auth/forgot-password", { email: "unknown@example.com" }); assert.equal(r.status, 200); assert.equal(emails.length, 0);
});
test("Google creates passwordless user, with incomplete profile and no fake phone/category", async () => {
  const r = await callback(await googleStart()); assert.equal(r.status, 302); assert.match(r.headers.get("location"), /auth=success/);
  const u = await User.findOne().select("+password"); assert.equal(u.password, undefined); assert.equal(u.phone, undefined); assert.equal(u.userType, undefined); assert.equal(u.profileCompleted, false);
  assert.equal((await request("/auth/me", undefined, cookie(r))).status, 200);
});
test("returning Google account reuses the same MongoDB ID", async () => {
  await callback(await googleStart()); const first = await User.findOne();
  await callback(await googleStart()); assert.equal(await User.countDocuments(), 1); assert.equal((await User.findOne()).id, first.id);
});
test("multiple Google-only users do not conflict on absent phone", async () => {
  await callback(await googleStart()); identity = { ...identity, googleId: "another-google", email: "other@example.com" };
  await callback(await googleStart()); assert.equal(await User.countDocuments(), 2);
});
test("Google email collision does not silently link an existing account", async () => {
  await signup(); identity.email = input.personalEmail;
  const r = await callback(await googleStart()); assert.match(r.headers.get("location"), /account_link_required/); assert.equal(cookie(r), undefined); assert.equal((await User.findOne()).googleId, undefined);
});
test("Google callback rejects missing/wrong browser binding and replay", async () => {
  const start = await googleStart();
  const wrong = await request(`/auth/google/callback?state=${start.state}&code=test-code`, undefined, "mes_oauth=wrong"); assert.match(wrong.headers.get("location"), /google_failed/);
  const good = await callback(start); assert.match(good.headers.get("location"), /auth=success/);
  const replay = await callback(start); assert.match(replay.headers.get("location"), /google_failed/); assert.equal(await User.countDocuments(), 1);
});
test("expired OAuth attempt and Google denial do not log in", async () => {
  const start = await googleStart(); await Attempt.updateMany({}, { expiresAt: new Date(Date.now() - 1) });
  assert.match((await callback(start)).headers.get("location"), /google_failed/);
  const second = await googleStart();
  const denied = await request(`/auth/google/callback?state=${second.state}&error=access_denied`, undefined, second.browser);
  assert.equal(denied.status, 302); assert.match(denied.headers.get("location"), /google_cancelled/); assert.equal(await User.countDocuments(), 0);
});
test("Google verification failure creates no user", async () => {
  googleFailure = true; const r = await callback(await googleStart()); assert.match(r.headers.get("location"), /google_failed/); assert.equal(await User.countDocuments(), 0);
});
test("linking requires password and keeps existing MongoDB ID", async () => {
  const { cookie: c } = await signup(); const first = await User.findOne(); identity.email = input.personalEmail;
  const bad = await request("/auth/google/link", { currentPassword: "wrong" }, c); assert.equal(bad.status, 401);
  const start = await googleStart(c, { currentPassword: input.password });
  const r = await callback(start, c); assert.match(r.headers.get("location"), /auth=linked/);
  const u = await User.findOne(); assert.equal(u.id, first.id); assert.equal(u.googleId, identity.googleId); assert.equal(await User.countDocuments(), 1);
});
test("linking fails if session revoked during Google flow", async () => {
  const { cookie: c } = await signup(); identity.email = input.personalEmail;
  const start = await googleStart(c, { currentPassword: input.password }); await request("/auth/logout", {}, c);
  assert.match((await callback(start, c)).headers.get("location"), /google_failed/); assert.equal((await User.findOne()).googleId, undefined);
});
test("linking refuses a different Google email", async () => {
  const { cookie: c } = await signup(); const start = await googleStart(c, { currentPassword: input.password });
  assert.match((await callback(start, c)).headers.get("location"), /account_link_required/); assert.equal((await User.findOne()).googleId, undefined);
});
test("production config refuses local mail and HTTP settings", () => {
  assert.throws(() => readConfig({ ...config, NODE_ENV: "production", MONGODB_URL: "mongodb://localhost:27017" }));
});
test("real Google service enforces ID-token nonce and verified email", async () => {
  const oldGet = OAuth2Client.prototype.getToken, oldVerify = OAuth2Client.prototype.verifyIdToken;
  let claims = { sub: "sub", email: "test@example.com", email_verified: true, nonce: "wrong" };
  OAuth2Client.prototype.getToken = async () => ({ tokens: { id_token: "mocked-token" } });
  OAuth2Client.prototype.verifyIdToken = async () => ({ getPayload: () => claims });
  try {
    const service = createGoogleService(config);
    await assert.rejects(service.verify({ code: "x", codeVerifier: "x", nonce: "right" }));
    claims = { ...claims, nonce: "right", email_verified: false };
    await assert.rejects(service.verify({ code: "x", codeVerifier: "x", nonce: "right" }));
    claims.email_verified = true;
    assert.equal((await service.verify({ code: "x", codeVerifier: "x", nonce: "right" })).googleId, "sub");
  } finally { OAuth2Client.prototype.getToken = oldGet; OAuth2Client.prototype.verifyIdToken = oldVerify; }
});
