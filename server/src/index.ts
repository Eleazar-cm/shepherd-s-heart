import { env } from "./config/env.js";
import { connectDb } from "./config/db.js";
import { createApp } from "./app.js";
import { registerRemindersCron } from "./jobs/reminders.cron.js";

async function main() {
  try {
    await connectDb();
  } catch (err) {
    console.error("Failed to connect to MongoDB. Is `mongod` running?");
    console.error(err);
    process.exit(1);
  }

  registerRemindersCron();

  const app = createApp();
  app.listen(env.PORT, () => {
    console.log(`Server listening on http://localhost:${env.PORT}`);
  });
}

void main();
