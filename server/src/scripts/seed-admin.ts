import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";

// Runs from env vars only (no other server config needed):
//   MONGODB_URI=<Atlas connection string>
//   SEED_ADMIN_USERNAME (optional, default "admin")
//   SEED_ADMIN_PIN (4 digits, optional, default "1234")
//   SEED_ADMIN_DISPLAY_NAME (optional, default "Admin")
async function main() {
  const mongodbUri = process.env.MONGODB_URI;
  if (!mongodbUri) throw new Error("MONGODB_URI is required");

  const username = (process.env.SEED_ADMIN_USERNAME ?? "admin").toLowerCase();
  const pin = process.env.SEED_ADMIN_PIN ?? "1234";
  const displayName = process.env.SEED_ADMIN_DISPLAY_NAME ?? "Admin";

  if (!/^\d{4}$/.test(pin)) throw new Error("SEED_ADMIN_PIN must be exactly 4 digits");

  // Connect directly so this script does not need the API's other required env vars.
  mongoose.set("strictQuery", true);
  await mongoose.connect(mongodbUri);

  const existingAdminCount = await UserRole.countDocuments({ role: "admin" });
  if (existingAdminCount > 0) {
    console.log("An admin account already exists — refusing to seed another one. Exiting.");
    await mongoose.disconnect();
    return;
  }

  let profile = await Profile.findOne({ username });
  const pinHash = await bcrypt.hash(pin, 10);

  if (!profile) {
    profile = await Profile.create({ username, pinHash, displayName });
    console.log(`Created profile for "${username}".`);
  } else {
    profile.pinHash = pinHash;
    await profile.save();
    console.log(`Profile "${username}" already existed — updated its PIN.`);
  }

  await UserRole.updateOne({ userId: profile._id, role: "admin" }, { $setOnInsert: { userId: profile._id, role: "admin" } }, { upsert: true });

  console.log(`Seeded admin user "${username}" with PIN ${pin}. Change this PIN after first login.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
