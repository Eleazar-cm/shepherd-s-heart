import { UserRole } from "../models/UserRole.js";
import { Member } from "../models/Member.js";
import { Event } from "../models/Event.js";
import { Notification } from "../models/Notification.js";
import { ReminderLog } from "../models/ReminderLog.js";
import { PreachingSchedule } from "../models/PreachingSchedule.js";
import { sendEmail } from "./email.service.js";
import { resolveAssignees, describeRoles } from "./preaching.service.js";

const LEADER_ROLES = ["admin", "pastor", "family_head", "staff"] as const;

export interface RunRemindersResult {
  birthdayCount: number;
  eventCount: number;
  preachingReminderCount: number;
  recipients: number;
}

export async function runReminders(): Promise<RunRemindersResult> {
  const leaderRoleRows = await UserRole.find({ role: { $in: LEADER_ROLES } });
  const leaderIds = [...new Set(leaderRoleRows.map((r) => r.userId.toString()))];

  let birthdayCount = 0;
  let eventCount = 0;

  // ---- Birthdays today ----
  const now = new Date();
  // Use UTC components so this doesn't shift a day depending on server timezone
  // (the original Postgres version compared date_of_birth as a plain string, which
  // sidestepped timezone ambiguity entirely — UTC here is the closest equivalent).
  const todayMonth = now.getUTCMonth() + 1;
  const todayDay = now.getUTCDate();
  const todayYear = now.getUTCFullYear();

  const members = await Member.find({ status: "Active", dateOfBirth: { $ne: null } });

  for (const member of members) {
    const dob = member.dateOfBirth!;
    if (dob.getUTCMonth() + 1 !== todayMonth || dob.getUTCDate() !== todayDay) continue;

    const key = `birthday:${member._id.toString()}:${todayYear}`;
    const existing = await ReminderLog.findOne({ reminderKey: key });
    if (existing) continue;

    const name = `${member.firstName} ${member.lastName}`;
    if (leaderIds.length > 0) {
      await Notification.insertMany(
        leaderIds.map((userId) => ({
          userId,
          title: `🎂 Birthday today: ${name}`,
          body: "Wish them well!",
          category: "birthday",
          link: "/admin?tab=birthdays",
        })),
      );
    }

    if (member.email) {
      try {
        await sendEmail({
          to: member.email,
          subject: `Happy Birthday, ${member.firstName}!`,
          text: `Happy birthday, ${member.firstName}! 🎉 Wishing you a joyful year ahead from all of us at church.`,
        });
      } catch {
        // Email delivery failure shouldn't block logging/notifications
      }
    }

    await ReminderLog.create({ reminderKey: key, triggerType: "birthday", payload: { memberId: member._id } });
    birthdayCount++;
  }

  // ---- Events starting in next 24h ----
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const events = await Event.find({ startTime: { $gte: now, $lte: in24h } });

  for (const event of events) {
    const key = `event24h:${event._id.toString()}`;
    const existing = await ReminderLog.findOne({ reminderKey: key });
    if (existing) continue;

    const when = event.startTime.toLocaleString();
    const title = `📅 Event tomorrow: ${event.title}`;
    const body = `${when}${event.location ? ` • ${event.location}` : ""}`;

    if (leaderIds.length > 0) {
      await Notification.insertMany(
        leaderIds.map((userId) => ({ userId, title, body, category: "event", link: "/events" })),
      );
    }

    await ReminderLog.create({ reminderKey: key, triggerType: "event24h", payload: { eventId: event._id } });
    eventCount++;
  }

  // ---- Leader/preacher reminders for tomorrow's service ----
  // Calendar-day match (like birthdays above) rather than a rolling 24h window, since
  // what matters is "the service is tomorrow", not the exact hour this cron happens to run.
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowMonth = tomorrow.getUTCMonth();
  const tomorrowDate = tomorrow.getUTCDate();
  const tomorrowYear = tomorrow.getUTCFullYear();

  let preachingReminderCount = 0;
  const upcomingServices = await PreachingSchedule.find();

  for (const entry of upcomingServices) {
    const d = entry.serviceDate;
    if (d.getUTCFullYear() !== tomorrowYear || d.getUTCMonth() !== tomorrowMonth || d.getUTCDate() !== tomorrowDate) continue;

    const assignees = await resolveAssignees(entry);
    for (const { profileId, roles } of assignees) {
      const key = `preaching-reminder:${entry._id.toString()}:${profileId}`;
      const existing = await ReminderLog.findOne({ reminderKey: key });
      if (existing) continue;

      await Notification.create({
        userId: profileId,
        title: `Reminder: you're scheduled to ${describeRoles(roles)} tomorrow`,
        body: `${entry.topic} — ${d.toLocaleDateString()}`,
        category: "preaching-reminder",
        link: "/liturgy",
      });

      await ReminderLog.create({ reminderKey: key, triggerType: "preaching-reminder", payload: { entryId: entry._id, profileId } });
      preachingReminderCount++;
    }
  }

  return { birthdayCount, eventCount, preachingReminderCount, recipients: leaderIds.length };
}
