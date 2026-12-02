import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";
import { Member } from "../models/Member.js";
import { Event } from "../models/Event.js";
import { Notification } from "../models/Notification.js";
import { ReminderLog } from "../models/ReminderLog.js";
import { PreachingSchedule } from "../models/PreachingSchedule.js";
import { runReminders } from "../services/reminders.service.js";

describe("runReminders", () => {
  it("detects a birthday today and an event in the next 24h, and dedupes on a second run", async () => {
    const pinHash = await bcrypt.hash("1234", 10);
    const admin = await Profile.create({ username: "reminderadmin", pinHash, pinPlaintext: "1234", displayName: "Admin" });
    await UserRole.create({ userId: admin._id, role: "admin" });

    const today = new Date();
    await Member.create({
      firstName: "Kofi",
      lastName: "Mensah",
      family: "SHALOM",
      status: "Active",
      dateOfBirth: new Date(Date.UTC(1990, today.getUTCMonth(), today.getUTCDate())),
    });

    await Event.create({
      title: "Midweek Service",
      startTime: new Date(Date.now() + 12 * 60 * 60 * 1000),
    });

    const first = await runReminders();
    expect(first.birthdayCount).toBe(1);
    expect(first.eventCount).toBe(1);
    expect(first.recipients).toBe(1);

    const notifications = await Notification.find({ userId: admin._id });
    expect(notifications).toHaveLength(2);

    const logs = await ReminderLog.find();
    expect(logs).toHaveLength(2);

    const second = await runReminders();
    expect(second.birthdayCount).toBe(0);
    expect(second.eventCount).toBe(0);

    const notificationsAfterSecondRun = await Notification.find({ userId: admin._id });
    expect(notificationsAfterSecondRun).toHaveLength(2);
  });

  it("does not notify finance/aux_secretary/guest_preacher-only users", async () => {
    const pinHash = await bcrypt.hash("1234", 10);
    const finance = await Profile.create({ username: "financeonly", pinHash, pinPlaintext: "1234", displayName: "Finance" });
    await UserRole.create({ userId: finance._id, role: "finance" });

    const today = new Date();
    await Member.create({
      firstName: "Ama",
      lastName: "Owusu",
      family: "JIREH",
      status: "Active",
      dateOfBirth: new Date(Date.UTC(1985, today.getUTCMonth(), today.getUTCDate())),
    });

    const result = await runReminders();
    expect(result.recipients).toBe(0);
    expect(result.birthdayCount).toBe(1);

    const notifications = await Notification.find({ userId: finance._id });
    expect(notifications).toHaveLength(0);
  });

  it("reminds the leader/preacher the day before their scheduled service, and dedupes on a second run", async () => {
    const pinHash = await bcrypt.hash("1234", 10);
    const leaderProfile = await Profile.create({ username: "remindleader", pinHash, pinPlaintext: "1234", displayName: "Remind Leader" });

    const leaderMember = await Member.create({
      firstName: "Remind", lastName: "Leader", family: "SHALOM", status: "Active", ageGroup: "adult",
    });
    await Profile.findByIdAndUpdate(leaderProfile._id, { memberId: leaderMember._id });

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await PreachingSchedule.create({
      serviceDate: tomorrow,
      topic: "Walking in Faith",
      preacherName: "Guest Speaker",
      leaderMemberId: leaderMember._id,
      leader: "Remind Leader",
    });

    const first = await runReminders();
    expect(first.preachingReminderCount).toBe(1);

    const notifications = await Notification.find({ userId: leaderProfile._id, category: "preaching-reminder" });
    expect(notifications).toHaveLength(1);

    const second = await runReminders();
    expect(second.preachingReminderCount).toBe(0);

    const notificationsAfterSecondRun = await Notification.find({ userId: leaderProfile._id, category: "preaching-reminder" });
    expect(notificationsAfterSecondRun).toHaveLength(1);
  });
});
