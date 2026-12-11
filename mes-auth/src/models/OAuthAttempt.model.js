import mongoose from "mongoose";
const schema = new mongoose.Schema({
  stateHash: { type: String, unique: true, required: true },
  browserHash: { type: String, required: true },
  nonce: { type: String, required: true },
  codeVerifier: { type: String, required: true },
  mode: { type: String, enum: ["login", "link"], required: true },
  userId: { type: mongoose.Schema.Types.ObjectId },
  sessionHash: String,
  expiresAt: { type: Date, required: true },
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.model("OAuthAttempt", schema);
