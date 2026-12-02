import { Router } from "express";
import { z } from "zod";
import { YearlyTheme } from "../models/YearlyTheme.js";
import { PreachingSchedule, FAMILY_PILLARS, PREACHING_AUDIENCES, type IPreachingSchedule } from "../models/PreachingSchedule.js";
import { Event } from "../models/Event.js";
import { EventAttendance } from "../models/EventAttendance.js";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";
import { Notification } from "../models/Notification.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { isPastorOrAdmin } from "../services/roles.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { resolveAssignees, describeRoles } from "../services/preaching.service.js";

export const liturgyRouter = Router();

function eventPayloadFor(entry: IPreachingSchedule) {
  return {
    title: entry.serviceLabel ? `${entry.serviceLabel}: ${entry.topic}` : entry.topic,
    description: null,
    category: "Preaching",
    startTime: entry.serviceDate,
    leader: entry.leader,
  };
}

// Notifies whoever is newly assigned as leader/preacher on a schedule entry — comparing
// against the pre-update doc (null on create) so unrelated edits (e.g. just the topic)
// don't re-notify someone who was already assigned.
async function notifyNewAssignments(before: IPreachingSchedule | null, after: IPreachingSchedule) {
  const afterAssignees = await resolveAssignees(after);
  const beforeAssignees = before ? await resolveAssignees(before) : [];

  for (const { profileId, roles } of afterAssignees) {
    const previousRoles = beforeAssignees.find((a) => a.profileId === profileId)?.roles ?? [];
    const newRoles = roles.filter((r) => !previousRoles.includes(r));
    if (newRoles.length === 0) continue;

    await Notification.create({
      userId: profileId,
      title: `You're scheduled to ${describeRoles(newRoles)}`,
      body: `${after.topic} — ${new Date(after.serviceDate).toLocaleDateString()}`,
      category: "preaching",
      link: "/liturgy",
    });
  }
}

const themeSchema = z.object({
  year: z.coerce.number(),
  theme: z.string().trim().min(1),
  scripture: z.string().nullish(),
  description: z.string().nullish(),
  imageUrl: z.string().nullish(),
  createdBy: z.string().nullish(),
});

liturgyRouter.get(
  "/themes",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const themes = await YearlyTheme.find().sort({ year: -1 });
    res.json({ themes });
  }),
);

liturgyRouter.put(
  "/themes",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  asyncHandler(async (req, res) => {
    const parsed = themeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const { year, ...rest } = parsed.data;
    const theme = await YearlyTheme.findOneAndUpdate({ year }, { year, ...rest }, { new: true, upsert: true });
    res.json({ theme });
  }),
);

liturgyRouter.delete(
  "/themes/:id",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  asyncHandler(async (req, res) => {
    const theme = await YearlyTheme.findByIdAndDelete(req.params.id);
    if (!theme) return res.status(404).json({ error: "Theme not found" });
    res.json({ ok: true });
  }),
);

const scheduleSchema = z.object({
  serviceDate: z.coerce.date(),
  audience: z.enum(PREACHING_AUDIENCES),
  serviceLabel: z.string().nullish(),
  topic: z.string().trim().min(1),
  scripture: z.string().nullish(),
  preacherName: z.string().trim().min(1),
  preacherUserId: z.string().nullish(),
  isGuest: z.boolean().optional(),
  family: z.enum(FAMILY_PILLARS).nullish(),
  leader: z.string().nullish(),
  leaderMemberId: z.string().nullish(),
  preacherMemberId: z.string().nullish(),
  gaReader: z.string().nullish(),
  gaReaderMemberId: z.string().nullish(),
  notes: z.string().nullish(),
  createdBy: z.string().nullish(),
});

liturgyRouter.get(
  "/preaching-schedule/guest-preacher-users",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  asyncHandler(async (_req, res) => {
    const roleRows = await UserRole.find({ role: "guest_preacher" });
    const profiles = await Profile.find({ _id: { $in: roleRows.map((r) => r.userId) } }).sort({ displayName: 1 });
    res.json({
      users: profiles.map((p) => ({ id: p._id.toString(), username: p.username, displayName: p.displayName })),
    });
  }),
);

liturgyRouter.get(
  "/preaching-schedule",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const schedule = await PreachingSchedule.find().sort({ serviceDate: 1 });
    for (const entry of schedule) {
      if (!entry.eventId) {
        const event = await Event.create(eventPayloadFor(entry));
        entry.eventId = event._id;
        await entry.save();
      } else {
        await Event.findByIdAndUpdate(entry.eventId, eventPayloadFor(entry));
      }
    }
    res.json({ schedule });
  }),
);

liturgyRouter.post(
  "/preaching-schedule",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  asyncHandler(async (req, res) => {
    const parsed = scheduleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const entry = await PreachingSchedule.create(parsed.data);
    const event = await Event.create(eventPayloadFor(entry));
    entry.eventId = event._id;
    await entry.save();
    await notifyNewAssignments(null, entry);
    res.status(201).json({ entry });
  }),
);

liturgyRouter.patch(
  "/preaching-schedule/:id",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  asyncHandler(async (req, res) => {
    const parsed = scheduleSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const before = await PreachingSchedule.findById(req.params.id);
    if (!before) return res.status(404).json({ error: "Schedule entry not found" });
    const entry = await PreachingSchedule.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    if (!entry) return res.status(404).json({ error: "Schedule entry not found" });
    await notifyNewAssignments(before, entry);
    if (entry.eventId) {
      await Event.findByIdAndUpdate(entry.eventId, eventPayloadFor(entry));
    } else {
      const event = await Event.create(eventPayloadFor(entry));
      entry.eventId = event._id;
      await entry.save();
    }
    res.json({ entry });
  }),
);

liturgyRouter.delete(
  "/preaching-schedule/:id",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  asyncHandler(async (req, res) => {
    const entry = await PreachingSchedule.findByIdAndDelete(req.params.id);
    if (!entry) return res.status(404).json({ error: "Schedule entry not found" });
    if (entry.eventId) {
      await Event.findByIdAndDelete(entry.eventId);
      await EventAttendance.deleteMany({ eventId: entry.eventId });
    }
    res.json({ ok: true });
  }),
);
