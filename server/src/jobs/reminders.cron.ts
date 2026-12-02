import cron from "node-cron";
import { runReminders } from "../services/reminders.service.js";

/** Runs daily at 7am server time — birthday-today + event-in-24h detection. */
export function registerRemindersCron() {
  cron.schedule("0 7 * * *", async () => {
    try {
      const result = await runReminders();
      console.log("[reminders] ran:", result);
    } catch (err) {
      console.error("[reminders] failed:", err);
    }
  });
}
