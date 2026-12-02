import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Profile } from "../models/Profile.js";
import { UserRole, ROLES } from "../models/UserRole.js";
import { AuxiliarySecretary, AUXILIARY_GROUPS } from "../models/AuxiliarySecretary.js";
import { FamilyHead } from "../models/FamilyHead.js";
import { CHURCH_FAMILIES } from "../models/Member.js";
import { PreachingSchedule } from "../models/PreachingSchedule.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { runReminders } from "../services/reminders.service.js";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole("admin"));

adminRouter.post(
  "/run-reminders",
  asyncHandler(async (_req, res) => {
    const result = await runReminders();
    res.json({ ok: true, ...result });
  }),
);

adminRouter.get(
  "/users",
  asyncHandler(async (_req, res) => {
    const profiles = await Profile.find().sort({ displayName: 1 });
    const roleRows = await UserRole.find();
    const rolesByUser = new Map<string, string[]>();
    for (const r of roleRows) {
      const key = r.userId.toString();
      const list = rolesByUser.get(key) ?? [];
      list.push(r.role);
      rolesByUser.set(key, list);
    }
    const users = profiles.map((p) => ({
      id: p._id.toString(),
      username: p.username,
      displayName: p.displayName,
      roles: rolesByUser.get(p._id.toString()) ?? [],
      memberId: p.memberId?.toString() ?? null,
    }));
    res.json({ users });
  }),
);

adminRouter.get(
  "/users/pins",
  asyncHandler(async (_req, res) => {
    const profiles = await Profile.find().select("_id pinPlaintext");
    res.json({ pins: profiles.map((p) => ({ id: p._id.toString(), pin: p.pinPlaintext })) });
  }),
);

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,40}$/, "Username must be 3-40 chars (a-z, 0-9, . _ -)"),
  pin: z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits"),
  displayName: z.string().trim().optional(),
  role: z.enum(ROLES).optional(),
  family: z.enum(CHURCH_FAMILIES).optional(),
  auxiliary: z.enum(AUXILIARY_GROUPS).optional(),
  preachingScheduleId: z.string().optional(),
  memberId: z.string().nullish(),
});

adminRouter.post(
  "/users",
  asyncHandler(async (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const { username, pin, displayName, role, family, auxiliary, preachingScheduleId, memberId } = parsed.data;

    const existing = await Profile.findOne({ username });
    if (existing) return res.status(400).json({ error: "Username already taken" });

    if (memberId) {
      const alreadyLinked = await Profile.findOne({ memberId });
      if (alreadyLinked) return res.status(400).json({ error: "This member already has an account" });
    }

    const pinHash = await bcrypt.hash(pin, 10);
    const profile = await Profile.create({
      username, pinHash, pinPlaintext: pin, displayName: displayName || username,
      ...(memberId ? { memberId } : {}),
    });
    if (role) {
      await UserRole.create({ userId: profile._id, role });
    }

    if (role === "family_head" && family) {
      await FamilyHead.create({ userId: profile._id, family });
    } else if (role === "aux_secretary" && auxiliary) {
      await AuxiliarySecretary.create({ userId: profile._id, auxiliary });
    } else if (role === "guest_preacher" && preachingScheduleId) {
      await PreachingSchedule.findByIdAndUpdate(preachingScheduleId, { preacherUserId: profile._id, isGuest: true });
    }

    res.status(201).json({ ok: true, userId: profile._id.toString() });
  }),
);

const updateProfileSchema = z.object({
  displayName: z.string().trim().optional(),
  phone: z.string().trim().nullish(),
});

adminRouter.patch(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const profile = await Profile.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    if (!profile) return res.status(404).json({ error: "User not found" });
    res.json({ ok: true });
  }),
);

const resetPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits"),
});

adminRouter.post(
  "/users/:id/reset-pin",
  asyncHandler(async (req, res) => {
    const parsed = resetPinSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const pinHash = await bcrypt.hash(parsed.data.pin, 10);
    const profile = await Profile.findByIdAndUpdate(
      req.params.id,
      { pinHash, pinPlaintext: parsed.data.pin },
      { new: true },
    );
    if (!profile) return res.status(404).json({ error: "User not found" });
    res.json({ ok: true });
  }),
);

adminRouter.delete(
  "/users/:id",
  asyncHandler(async (req, res) => {
    if (req.params.id === req.user!.id) {
      return res.status(400).json({ error: "You cannot delete your own account" });
    }
    const profile = await Profile.findByIdAndDelete(req.params.id);
    if (!profile) return res.status(404).json({ error: "User not found" });
    await UserRole.deleteMany({ userId: req.params.id });
    res.json({ ok: true });
  }),
);

const setRoleSchema = z.object({ role: z.enum(ROLES) });

adminRouter.put(
  "/users/:id/role",
  asyncHandler(async (req, res) => {
    const parsed = setRoleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    await UserRole.deleteMany({ userId: req.params.id });
    await UserRole.create({ userId: req.params.id, role: parsed.data.role });
    res.json({ ok: true });
  }),
);

const auxSecSchema = z.object({
  userId: z.string(),
  auxiliary: z.enum(AUXILIARY_GROUPS),
});

adminRouter.get(
  "/auxiliary-secretaries",
  asyncHandler(async (_req, res) => {
    const secs = await AuxiliarySecretary.find();
    res.json({ auxiliarySecretaries: secs });
  }),
);

adminRouter.post(
  "/auxiliary-secretaries",
  asyncHandler(async (req, res) => {
    const parsed = auxSecSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const sec = await AuxiliarySecretary.create(parsed.data);
    res.status(201).json({ auxiliarySecretary: sec });
  }),
);

adminRouter.delete(
  "/auxiliary-secretaries/:id",
  asyncHandler(async (req, res) => {
    const sec = await AuxiliarySecretary.findByIdAndDelete(req.params.id);
    if (!sec) return res.status(404).json({ error: "Not found" });
    res.json({ ok: true });
  }),
);

const familyHeadSchema = z.object({
  userId: z.string(),
  family: z.enum(CHURCH_FAMILIES),
});

adminRouter.get(
  "/family-heads",
  asyncHandler(async (_req, res) => {
    const heads = await FamilyHead.find();
    res.json({ familyHeads: heads });
  }),
);

adminRouter.post(
  "/family-heads",
  asyncHandler(async (req, res) => {
    const parsed = familyHeadSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const head = await FamilyHead.create(parsed.data);
    res.status(201).json({ familyHead: head });
  }),
);

adminRouter.delete(
  "/family-heads/:id",
  asyncHandler(async (req, res) => {
    const head = await FamilyHead.findByIdAndDelete(req.params.id);
    if (!head) return res.status(404).json({ error: "Not found" });
    res.json({ ok: true });
  }),
);
