import bcrypt from "bcryptjs";
import { env } from "../config/env.js";
import { connectDb, disconnectDb } from "../config/db.js";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";

async function main() {
  const username = (process.env.SEED_ADMIN_USERNAME ?? "admin").toLowerCase();
  const pin = process.env.SEED_ADMIN_PIN ?? "1234";
  const displayName = process.env.SEED_ADMIN_DISPLAY_NAME ?? "Admin";

  if (!/^\d{4}$/.test(pin)) throw new Error("SEED_ADMIN_PIN must be exactly 4 digits");

  await connectDb(env.MONGODB_URI);

  const existingAdminCount = await UserRole.countDocuments({ role: "admin" });
  if (existingAdminCount > 0) {
    console.log("An admin account already exists — refusing to seed another one. Exiting.");
    await disconnectDb();
    return;
  }

  let profile = await Profile.findOne({ username });
  const pinHash = await bcrypt.hash(pin, 10);

  if (!profile) {
    profile = await Profile.create({ username, pinHash, pinPlaintext: pin, displayName });
    console.log(`Created profile for "${username}".`);
  } else {
    profile.pinHash = pinHash;
    profile.pinPlaintext = pin;
    await profile.save();
    console.log(`Profile "${username}" already existed — updated its PIN.`);
  }

  await UserRole.updateOne({ userId: profile._id, role: "admin" }, { $setOnInsert: { userId: profile._id, role: "admin" } }, { upsert: true });

  console.log(`Seeded admin user "${username}" with PIN ${pin}. Change this PIN after first login.`);
  await disconnectDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
