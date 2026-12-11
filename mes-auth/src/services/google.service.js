import { OAuth2Client, CodeChallengeMethod } from "google-auth-library";
import { equal, fail } from "../utils/security.js";
export function createGoogleService(config) {
  const client = new OAuth2Client(config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET, config.GOOGLE_CALLBACK_URL);
  return {
    enabled: Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET),
    async start({ state, nonce }) {
      const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
      const url = client.generateAuthUrl({
        scope: ["openid", "email", "profile"], state, nonce,
        code_challenge: codeChallenge, code_challenge_method: CodeChallengeMethod.S256,
        access_type: "online", prompt: "select_account",
      });
      return { codeVerifier, url };
    },
    async verify({ code, codeVerifier, nonce }) {
      try {
        const { tokens } = await client.getToken({ code, codeVerifier, redirect_uri: config.GOOGLE_CALLBACK_URL });
        if (!tokens.id_token) throw new Error("Missing ID token");
        const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: config.GOOGLE_CLIENT_ID });
        const identity = ticket.getPayload();
        if (!identity?.sub || !identity.email || identity.email_verified !== true || !equal(identity.nonce, nonce)) throw new Error("Invalid identity");
        // No Google access/refresh tokens are saved or returned to the browser.
        return { googleId: identity.sub, email: identity.email.trim().toLowerCase(), name: identity.name || identity.email.split("@")[0] };
      } catch {
        throw fail(401, "Google verification failed. Start sign-in again.");
      }
    },
  };
}
