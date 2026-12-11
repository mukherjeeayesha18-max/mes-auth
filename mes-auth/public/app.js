const $ = selector => document.querySelector(selector);
function show(message, error = false) { $("#message").textContent = message; $("#message").className = error ? "error" : ""; }
async function api(path, body) {
  const response = await fetch(`/auth${path}`, { method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? {} : { "Content-Type": "application/json", "X-MES-Request": "1" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || "Request failed.");
  return result;
}
async function refreshUser() {
  const response = await fetch("/auth/me", { credentials: "include" });
  const result = await response.json();
  const user = response.ok ? result.payload : null;
  $("#signed-in").hidden = !user;
  $("#signed-out").hidden = Boolean(user);
  $("#user").textContent = user ? JSON.stringify(user, null, 2) : "";
  $("#link-form").hidden = Boolean(user?.googleLinked);
  $("#profile-note").textContent = user && !user.profileCompleted ? "Google login works. Your MES profile still needs details; that form is outside this auth demo." : "";
}
function form(id, endpoint, after) {
  $(id).addEventListener("submit", async event => {
    event.preventDefault();
    const el = event.currentTarget, button = event.submitter;
    if (button) button.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(el));
      if (endpoint === "/register" && !data.regNumber) delete data.regNumber;
      const result = await api(endpoint, data);
      show(result.message);
      if (after) await after(result, data);
      el.querySelectorAll('input[type="password"]').forEach(input => { input.value = ""; });
    } catch (error) { show(error.message, true); }
    finally { if (button) button.disabled = false; }
  });
}
form("#register-form", "/register", refreshUser);
form("#login-form", "/login", refreshUser);
form("#forgot-form", "/forgot-password");
form("#reset-form", "/reset-password", refreshUser);
form("#link-form", "/google/link", async result => { window.location.assign(result.payload.url); });
$("#logout").onclick = async () => {
  try { show((await api("/logout", {})).message); await refreshUser(); }
  catch (error) { show(error.message, true); }
};
async function initialize() {
  const health = await fetch("/health-check").then(r => r.json());
  const h = health.payload;
  $("#health").textContent = `MongoDB: ${h.databaseConnected ? "connected" : "not connected — add MONGODB_URL and restart"}. Google: ${h.googleConfigured ? "configured" : "not configured"}. ${h.emailMode === "file" ? "Local mailbox mode: reset links are saved in .dev-mail; no emails are sent." : "Email delivery: SMTP."}`;
  const params = new URLSearchParams(location.search);
  const resetToken = params.get("resetToken");
  if (resetToken) {
    $("#reset-form [name=token]").value = resetToken;
    $("#reset-form").hidden = false;
    $("#reset-form").scrollIntoView({ behavior: "smooth" });
    history.replaceState(null, "", location.pathname);
    show("Reset link opened. Choose a new password.");
  }
  const errors = { google_cancelled: "Google sign-in was cancelled. You can try again.", account_link_required: "An account conflict occurred. If you already registered with this email, sign in with your password, then link the Google account with the same email.", google_failed: "Google login failed or expired. Start again; check your credentials and callback URL if it keeps failing." };
  if (params.has("authError")) show(errors[params.get("authError")] || "Sign-in failed.", true);
  else if (params.has("auth")) show(params.get("auth") === "linked" ? "Google linked to your existing MES account." : "Google sign-in successful.");
  if (params.has("auth") || params.has("authError")) history.replaceState(null, "", location.pathname);
  await refreshUser();
}
initialize().catch(error => show(error.message, true));
