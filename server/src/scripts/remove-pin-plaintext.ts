import { env } from "../config/env.js";
import { connectDb, disconnectDb } from "../config/db.js";
import { Profile } from "../models/Profile.js";

// One-time cleanup: drop the old plaintext PIN field from existing Profile docs.
async function main() {
  await connectDb(env.MONGODB_URI);
  const result = await Profile.collection.updateMany(
    { pinPlaintext: { $exists: true } },
    { $unset: { pinPlaintext: "" } },
  );
  console.log(`Removed pinPlaintext from ${result.modifiedCount} profile(s).`);
  await disconnectDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
