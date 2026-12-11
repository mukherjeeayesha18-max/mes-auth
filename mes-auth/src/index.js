import mongoose from "mongoose";
import { readConfig } from "./utils/envConfig.js";
import { createApp } from "./server.js";
import { createMailer } from "./services/email.service.js";
import { createGoogleService } from "./services/google.service.js";
import User from "./models/User.model.js";
import PasswordReset from "./models/PasswordReset.model.js";
import AuthSession from "./models/AuthSession.model.js";
import OAuthAttempt from "./models/OAuthAttempt.model.js";
const config = readConfig();
mongoose.set("bufferCommands", false);
if (config.MONGODB_URL) {
  try {
    await mongoose.connect(config.MONGODB_URL, { dbName: config.MONGODB_DB_NAME, autoIndex: false, serverSelectionTimeoutMS: 10000 });
    // Explicitly create required unique/TTL indexes. Never automatically drop old indexes.
    for (const model of [User, PasswordReset, AuthSession, OAuthAttempt]) await model.createIndexes();
    console.log("MongoDB connected; authentication indexes ready.");
  } catch {
    console.error("MongoDB connection/index setup failed. Check URI, IP access and database/index configuration. No credentials printed.");
    await mongoose.disconnect();
    process.exit(1);
  }
} else if (config.NODE_ENV === "production") {
  throw new Error("MongoDB is required in production.");
} else {
  console.log("No MongoDB configured. Test page/health work; auth endpoints will return 503.");
}
const app = createApp({ config, google: createGoogleService(config), sendEmail: createMailer(config) });
const server = app.listen(config.PORT, config.HOST, () => console.log(`MES auth: http://localhost:${config.PORT}`));
server.on("error", () => { console.error("Could not start server. Is the port already in use?"); process.exit(1); });
function shutdown() {
  server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
