import { Router, type Request } from "express";
import { z } from "zod";
import { Group, GROUP_SERVICES } from "../models/Group.js";
import { AUXILIARY_GROUPS } from "../models/AuxiliarySecretary.js";
import { GroupMember } from "../models/GroupMember.js";
import { Event } from "../models/Event.js";
import { EventAttendance } from "../models/EventAttendance.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { attachScope } from "../middleware/attachScope.js";
import { canManageMembership, canManageAttendance } from "../services/roles.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

export const groupsRouter = Router();

const groupSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().nullish(),
  category: z.string().nullish(),
  leader: z.string().nullish(),
  meetingDay: z.string().nullish(),
  meetingTime: z.string().nullish(),
  location: z.string().nullish(),
  auxiliary: z.enum(AUXILIARY_GROUPS).nullish(),
  service: z.enum(GROUP_SERVICES),
});

// Auxiliary Secretaries may only edit their own group's day-to-day info, never its
// name, category, service umbrella, or auxiliary tag (that's a staff-only reclassification).
const auxSecretaryGroupEditSchema = z.object({
  description: z.string().nullish(),
  leader: z.string().nullish(),
  meetingDay: z.string().nullish(),
  meetingTime: z.string().nullish(),
  location: z.string().nullish(),
}).strict();

function canAccessGroup(req: Request, groupId: string): boolean {
  if (canManageAttendance(req.user!.roles)) return true;
  return req.scope?.kind === "auxiliary" && req.scope.groupId?.toString() === groupId;
}

groupsRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const groups = await Group.find().sort({ name: 1 });
    res.json({ groups });
  }),
);

groupsRouter.post(
  "/",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const parsed = groupSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const group = await Group.create(parsed.data);
    res.status(201).json({ group });
  }),
);

groupsRouter.patch(
  "/:id",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const isFullEditor = canManageMembership(req.user!.roles);
    const isAuxSecretaryForGroup = req.scope?.kind === "auxiliary" && req.scope.groupId?.toString() === req.params.id;
    if (!isFullEditor && !isAuxSecretaryForGroup) return res.status(403).json({ error: "Forbidden" });

    const schema = isFullEditor ? groupSchema.partial() : auxSecretaryGroupEditSchema;
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const group = await Group.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    if (!group) return res.status(404).json({ error: "Group not found" });
    res.json({ group });
  }),
);

groupsRouter.delete(
  "/:id",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const group = await Group.findByIdAndDelete(req.params.id);
    if (!group) return res.status(404).json({ error: "Group not found" });
    await GroupMember.deleteMany({ groupId: req.params.id });
    res.json({ ok: true });
  }),
);

groupsRouter.get(
  "/memberships",
  requireAuth,
  requireCheck(canManageAttendance),
  asyncHandler(async (_req, res) => {
    const memberships = await GroupMember.find().populate<{ groupId: { _id: unknown; name: string } }>("groupId", "name");
    res.json({
      memberships: memberships
        .filter((m) => m.groupId)
        .map((m) => ({
          memberId: m.memberId.toString(),
          groupId: m.groupId._id!.toString(),
          groupName: m.groupId.name,
        })),
    });
  }),
);

groupsRouter.get(
  "/attendance-summary",
  requireAuth,
  requireCheck(canManageAttendance),
  asyncHandler(async (_req, res) => {
    const groups = await Group.find().sort({ name: 1 });
    const memberships = await GroupMember.find();

    const membersByGroup = new Map<string, string[]>();
    for (const gm of memberships) {
      const key = gm.groupId.toString();
      const list = membersByGroup.get(key) ?? [];
      list.push(gm.memberId.toString());
      membersByGroup.set(key, list);
    }

    const latestAttendance = await EventAttendance.findOne().sort({ createdAt: -1 });
    let event: { id: string; title: string; startTime: Date } | null = null;
    let presentSet = new Set<string>();

    if (latestAttendance) {
      const ev = await Event.findById(latestAttendance.eventId);
      if (ev) {
        event = { id: ev._id.toString(), title: ev.title, startTime: ev.startTime };
        const rows = await EventAttendance.find({ eventId: latestAttendance.eventId, present: true });
        presentSet = new Set(rows.map((r) => r.memberId.toString()));
      }
    }

    const summary = groups.map((g) => {
      const memberIds = membersByGroup.get(g._id.toString()) ?? [];
      const present = memberIds.filter((id) => presentSet.has(id)).length;
      return {
        groupId: g._id.toString(),
        name: g.name,
        totalMembers: memberIds.length,
        present,
        absent: memberIds.length - present,
      };
    });

    res.json({ event, groups: summary });
  }),
);

groupsRouter.get(
  "/:id/members",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    if (!canAccessGroup(req, req.params.id)) return res.status(403).json({ error: "Forbidden" });
    const memberships = await GroupMember.find({ groupId: req.params.id });
    res.json({ memberIds: memberships.map((m) => m.memberId.toString()) });
  }),
);

const groupMembersSchema = z.object({ memberIds: z.array(z.string()) });

groupsRouter.put(
  "/:id/members",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    if (!canAccessGroup(req, req.params.id)) return res.status(403).json({ error: "Forbidden" });
    const parsed = groupMembersSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const groupId = req.params.id;
    await GroupMember.deleteMany({ groupId });
    if (parsed.data.memberIds.length > 0) {
      await GroupMember.insertMany(parsed.data.memberIds.map((memberId) => ({ groupId, memberId })));
    }
    res.json({ ok: true });
  }),
);
