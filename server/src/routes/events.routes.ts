import { Router } from "express";
import { z } from "zod";
import { Event } from "../models/Event.js";
import { EventAttendance } from "../models/EventAttendance.js";
import { Member } from "../models/Member.js";
import { GroupMember } from "../models/GroupMember.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { attachScope } from "../middleware/attachScope.js";
import { canManageAttendance } from "../services/roles.service.js";
import type { ScopeContext } from "../services/scope.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

export const eventsRouter = Router();

/** Resolves the caller's allowed memberId set for a scoped request. `null` means unrestricted (no filter). */
async function allowedMemberIdsForScope(scope: ScopeContext): Promise<Set<string> | null> {
  if (scope.kind === "none") return null;
  if (scope.kind === "family") {
    const members = await Member.find({ family: scope.family }).select("_id");
    return new Set(members.map((m) => m._id.toString()));
  }
  if (scope.kind === "auxiliary" && scope.groupId) {
    const memberships = await GroupMember.find({ groupId: scope.groupId }).select("memberId");
    return new Set(memberships.map((m) => m.memberId.toString()));
  }
  return new Set();
}

const eventSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().nullish(),
  location: z.string().nullish(),
  category: z.string().nullish(),
  startTime: z.coerce.date(),
  endTime: z.coerce.date().nullish(),
  leader: z.string().nullish(),
});

eventsRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const events = await Event.find().sort({ startTime: 1 });
    res.json({ events });
  }),
);

eventsRouter.post(
  "/",
  requireAuth,
  requireCheck(canManageAttendance),
  asyncHandler(async (req, res) => {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const event = await Event.create(parsed.data);
    res.status(201).json({ event });
  }),
);

eventsRouter.get(
  "/weekly-report",
  requireAuth,
  requireCheck(canManageAttendance),
  asyncHandler(async (req, res) => {
    const weeks = Math.min(Math.max(Number(req.query.weeks) || 8, 1), 26);
    const activeMembers = await Member.countDocuments({ status: "Active" });
    const now = new Date();

    const report = [];
    for (let i = weeks - 1; i >= 0; i--) {
      const weekEnd = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000);
      const weekStart = new Date(weekEnd.getTime() - 7 * 24 * 60 * 60 * 1000);
      const weekEvents = await Event.find({ startTime: { $gte: weekStart, $lt: weekEnd } });

      let present = 0;
      let markedEvents = 0;
      for (const ev of weekEvents) {
        const rows = await EventAttendance.find({ eventId: ev._id });
        if (rows.length === 0) continue;
        markedEvents++;
        present += rows.filter((r) => r.present).length;
      }
      const absent = Math.max(markedEvents * activeMembers - present, 0);

      report.push({
        weekStart: weekStart.toISOString(),
        weekEnd: weekEnd.toISOString(),
        events: markedEvents,
        present,
        absent,
      });
    }

    res.json({ activeMembers, weeks: report });
  }),
);

eventsRouter.patch(
  "/:id",
  requireAuth,
  requireCheck(canManageAttendance),
  asyncHandler(async (req, res) => {
    const parsed = eventSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const event = await Event.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    if (!event) return res.status(404).json({ error: "Event not found" });
    res.json({ event });
  }),
);

eventsRouter.delete(
  "/:id",
  requireAuth,
  requireCheck(canManageAttendance),
  asyncHandler(async (req, res) => {
    const event = await Event.findByIdAndDelete(req.params.id);
    if (!event) return res.status(404).json({ error: "Event not found" });
    await EventAttendance.deleteMany({ eventId: req.params.id });
    res.json({ ok: true });
  }),
);

eventsRouter.get(
  "/attendance",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const allowed = await allowedMemberIdsForScope(req.scope!);
    const attendance = allowed
      ? await EventAttendance.find({ memberId: { $in: [...allowed] } })
      : await EventAttendance.find();
    res.json({ attendance });
  }),
);

eventsRouter.get(
  "/:id/attendance",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const allowed = await allowedMemberIdsForScope(req.scope!);
    const filter = allowed
      ? { eventId: req.params.id, memberId: { $in: [...allowed] } }
      : { eventId: req.params.id };
    const attendance = await EventAttendance.find(filter);
    res.json({ attendance });
  }),
);

const attendanceSchema = z.object({
  marks: z.array(z.object({ memberId: z.string(), present: z.boolean() })),
});

eventsRouter.post(
  "/:id/attendance",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const scope = req.scope!;
    const canWrite = canManageAttendance(req.user!.roles) || scope.kind === "family" || scope.kind === "auxiliary";
    if (!canWrite) return res.status(403).json({ error: "Forbidden" });

    const parsed = attendanceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });

    const eventId = req.params.id;

    const event = await Event.findById(eventId);
    if (!event) return res.status(404).json({ error: "Event not found" });
    const eventDay = new Date(event.startTime);
    eventDay.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (eventDay > today) {
      return res.status(403).json({ error: "Attendance can't be marked before the event date" });
    }

    if (!canManageAttendance(req.user!.roles)) {
      // Scoped callers can only ever touch their own slice of members — replace
      // just that slice, so their submission can't wipe out other families'/
      // groups' attendance rows already recorded for this event.
      const allowed = await allowedMemberIdsForScope(scope);
      const outOfScope = parsed.data.marks.some((m) => !allowed?.has(m.memberId));
      if (outOfScope) return res.status(403).json({ error: "Forbidden" });
      await EventAttendance.deleteMany({ eventId, memberId: { $in: [...(allowed ?? [])] } });
    } else {
      await EventAttendance.deleteMany({ eventId });
    }

    if (parsed.data.marks.length > 0) {
      await EventAttendance.insertMany(
        parsed.data.marks.map(({ memberId, present }) => ({ eventId, memberId, present })),
      );
    }
    res.json({ ok: true });
  }),
);
