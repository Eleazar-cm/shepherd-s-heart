import { env } from "./config/env.js";
import { connectDb } from "./config/db.js";
import { createApp } from "./app.js";
import { registerRemindersCron } from "./jobs/reminders.cron.js";

const HOST = "0.0.0.0";

async function main() {
  try {
    await connectDb();
  } catch (err) {
    console.error("Failed to connect to MongoDB. Check MONGODB_URI and network access.");
    console.error(err);
    process.exit(1);
  }

  registerRemindersCron();

  const app = createApp();
  app.listen(env.PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${env.PORT}`);
  });
}

void main();
