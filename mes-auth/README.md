# MES Authentication (Node.js, Express, MongoDB)

Standalone authentication starter based on the MES 2026 backend structure. Supports email/password and Google sign-in. It does not use Supabase and has no OTP flow. It does not implement tickets, payments, attendance, profile editing or role management.

## Run on Windows

1. Extract this ZIP into a new folder and open the folder containing `package.json` in VS Code.
2. In VS Code choose **Terminal → New Terminal**. Check `node -v` (Node.js 22+ recommended).
3. Run:

```powershell
npm install
npm run setup
npm start
```

`npm run setup` creates `.env` with random secrets. It does not overwrite an existing `.env`. Keep `.env` private.

Open **http://localhost:8080/** for the auth test page, or **http://localhost:8080/health-check** for status. The same server hosts the page and API, so no separate frontend server is needed. Use `localhost` consistently. Stop any existing process on port 8080 with Ctrl+C.

The test page and health check work before MongoDB is set up; auth actions return 503 until a MongoDB database is connected. There is no in-memory fake account storage.

## MongoDB setup

Use a team development Atlas cluster or local MongoDB. In Atlas, create a database user limited to the development database, add your current IP address in Network Access, and copy the Node.js connection string. Do not share the password or URI in chat. URL-encode special characters in the password.

In `.env`, set:

```env
MONGODB_URL=mongodb+srv://DB_USER:ENCODED_PASSWORD@YOUR_CLUSTER_HOST/?retryWrites=true&w=majority
MONGODB_DB_NAME=mes_auth_dev
```

Restart the server. The explicit database name avoids the reversed `prod`/`test` selection found in the supplied old startup code. Use a fresh development database initially. Startup creates the auth collections/indexes and fails rather than automatically dropping conflicting indexes.

Collections: `users`, `passwordresets`, `authsessions`, and `oauthattempts`. Expiration is checked by the application; MongoDB TTL cleanup runs asynchronously.

## Email/password flow

- **Register:** submit name, email, password, category, phone and (for MIT) registration number. Backend validates, hashes the password with bcrypt, creates the user directly, and signs the user in. Email ownership is not verified by this flow.
- **Login:** backend compares the submitted password to its bcrypt hash and sets the login cookie.
- **Forgot password:** backend returns the same message whether or not an eligible account exists. For password accounts it emails a single-use reset link, valid 20 minutes. The database stores only the link token hash. Creating another reset link invalidates older links.
- **Reset:** open the emailed link, enter a new password, and submit. Existing login sessions are revoked. Google-only accounts cannot reset/set a password through this flow.

Development defaults to `EMAIL_MODE=file`: it sends no real emails. It writes messages/links to `.dev-mail`, which is private and Git-ignored. Open the newest file locally to test. Production refuses file mode.

For SMTP delivery, configure:

```env
EMAIL_MODE=smtp
EMAIL_FROM=MES Auth <your-approved-sender@example.com>
SMTP_HOST=your-provider-host
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
```

Use a provider-approved sender and its supported credentials. Do not put these values in frontend code or Git.

## Google OAuth setup

In Google Cloud / Google Auth Platform:

1. Select/create a development project and configure the consent screen/audience. If Google's test mode requires test users, add your account.
2. Create an OAuth client of type **Web application**.
3. Set this exact Authorized redirect URI:

```text
http://localhost:8080/auth/google/callback
```

4. Put the credentials in your private `.env` and restart:

```env
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_CALLBACK_URL=http://localhost:8080/auth/google/callback
FRONTEND_URL=http://localhost:8080
```

The callback goes to Node.js, not Supabase. The server uses Google's Node library with authorization code flow, state, browser binding, nonce and PKCE. It verifies Google's ID token and email before creating/finding a user. Google provider tokens are not saved or sent to the browser. The client secret stays on the server.

Google users have no fake password and start with `profileCompleted: false`; completing the MES-specific profile is a separate feature. Google sign-in alone does not establish MIT/MAHE membership.

### Link Google to an existing password account

1. Sign in to the existing account with email/password.
2. In “Connect your Google account,” enter the current password.
3. Continue to Google and choose the same email as the MES account.
4. The server links the stable Google ID to that same MongoDB user. Its `_id` and existing ticket references remain unchanged.

The server never automatically merges accounts based only on matching email. Google-only accounts cannot add a password in this starter.

## Test page

1. Connect MongoDB and restart.
2. Register a test user. A new account is created immediately and signed in.
3. Log out and sign in with email/password.
4. Use Forgot password. In file mode, open the latest `.dev-mail` file and follow its local reset link.
5. Configure Google credentials and use Continue with Google.
6. To test linking, sign into a password account and connect a Google account with the same email.

## API

All browser POST requests require `credentials: "include"`, JSON, `X-MES-Request: 1`, and an allowed Origin. The included page sets these automatically. CORS is not authentication.

| Method | Route | Purpose |
|---|---|---|
| POST | `/auth/register` | Create and sign into email/password account |
| POST | `/auth/login` | Email/password login |
| POST | `/auth/forgot-password` | Request generic password reset response; sends link for eligible accounts |
| POST | `/auth/reset-password` | `{ token, newPassword }`; consume one-time link |
| GET | `/auth/google` | Navigate browser here to start Google sign-in |
| GET | `/auth/google/callback` | Google callback; do not call manually |
| POST | `/auth/google/link` | Authenticated; `{ currentPassword }`; returns a URL for Google authorization |
| GET | `/auth/me` | Return current signed-in user |
| POST | `/auth/logout` | Revoke current session and clear cookie |

Responses use `{ success, message, payload }`; `/auth/me` also returns `data` for compatibility. The JWT is in the HttpOnly `jwt` cookie, never in JSON or localStorage. `req.userId` remains the MongoDB ID to match the old ticket backend. Session lasts up to seven days with no automatic refresh; users sign in again after expiry.

## Code guide

| File | Responsibility |
|---|---|
| `src/index.js` | Read config, connect database, create indexes, start one server |
| `src/server.js` | Express middleware, CORS, routes, static test page, errors |
| `src/routes/auth.route.js` | Auth endpoints and rate limit |
| `src/controllers/auth.controller.js` | HTTP request/response and OAuth callback flow |
| `src/services/auth.service.js` | Registration, password checks, reset links, Google-user mapping and sessions |
| `src/services/google.service.js` | Google OAuth and verified identity |
| `src/models/User.model.js` | Shared MongoDB users, keeping familiar MES fields |
| `src/models/PasswordReset.model.js` | Hashed, expiring one-time reset tokens |
| `src/models/AuthSession.model.js` | Revocable sessions tied to JWT IDs |
| `src/models/OAuthAttempt.model.js` | Short-lived state, nonce and PKCE data |
| `src/middleware/auth.middleware.js` | Verify JWT, session and current Mongo user; attach `req.userId` |
| `public/app.js` | Test forms, fetch requests and login state |

## Integration notes

This is a new auth project, not a drop-in replacement for the complete MES backend. Keep the old repo unchanged while testing.

- The User model preserves familiar fields and MongoDB `_id`; ticket ownership can continue referencing that ID.
- Existing verified users with bcrypt password hashes can log in; bcrypt compares older cost-10 hashes too.
- JWT issuer/audience/session checks differ from last year. Existing JWTs require users to sign in again after migration.
- Review unique indexes before using an existing database. In particular, older non-sparse unique indexes on phone or registration data may conflict with incomplete Google profiles. Back up and audit existing records/indexes; never drop indexes blindly.
- Integrate the auth router/config/cookie policy into the shared server; do not replace teammates' server wholesale.
- Role checks, profile completion, ticket ownership, payment approval, and scanner permissions are separate responsibilities.
- Email/password signup does not verify control of the submitted email. Add a verified-email method only if the team requires it.

## Production review

Before launch, configure HTTPS, Atlas access/backups, real SMTP, Google production consent settings, trusted origins and secure cookies. Test the live provider callbacks and browser cookie behavior. Set `NODE_ENV=production`; production refuses local mail and requires MongoDB/HTTPS. Set `TRUST_PROXY_HOPS` to match the actual trusted reverse proxy. Per-process rate limiting needs a shared store or upstream limiter if deployed on multiple servers. Do not expose the test page in the production product.

## Tests

Run `npm test`. The tests use a temporary MongoDB test process and controlled email/Google test doubles; they do not use Atlas, send email, or authenticate to your Google project. Real provider setup still needs live end-to-end verification.

## Common issues

- `ENOENT`: terminal must be in the extracted folder containing `package.json`.
- 503 on auth: set MongoDB URL/database access and restart.
- `redirect_uri_mismatch`: Google callback must exactly match `GOOGLE_CALLBACK_URL`.
- `account_link_required`: sign into the existing account first and use its matching Google email.
- No real email: file mode intentionally writes `.dev-mail` messages.
- 429: wait for the rate limit.
- Port busy: stop the other process or change port and matching callback URL.

## References

- Google OpenID Connect: https://developers.google.com/identity/openid-connect/openid-connect
- Google Node.js auth library: https://github.com/googleapis/google-auth-library-nodejs
- Nodemailer SMTP: https://nodemailer.com/smtp
