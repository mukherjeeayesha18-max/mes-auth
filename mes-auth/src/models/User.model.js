import mongoose from "mongoose";
// Preserve last year's User IDs and field names. Google users may lack profile fields.
const schema = new mongoose.Schema({
  googleId: { type: String, unique: true, sparse: true },
  name: { type: String, required: true },
  personalEmail: { type: String, required: true, unique: true, trim: true, lowercase: true },
  password: { type: String, select: false },
  userType: { type: String, enum: ["MIT", "NON_MIT"] },
  phone: { type: String, unique: true, sparse: true },
  regNumber: { type: String, unique: true, sparse: true },
  learnerEmail: { type: String, unique: true, sparse: true },
  isVerified: { type: Boolean, default: false },
  profileCompleted: { type: Boolean, default: false },
  referrerTag: { type: String, default: null },
  authVersion: { type: Number, default: 0, select: false },
}, { timestamps: true });
export default mongoose.model("User", schema);
