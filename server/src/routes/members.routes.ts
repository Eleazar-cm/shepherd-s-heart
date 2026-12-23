import { Router } from "express";
import { z } from "zod";
import { Member, CHURCH_FAMILIES, MEMBER_STATUSES, AGE_GROUPS, type IMember } from "../models/Member.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { attachScope } from "../middleware/attachScope.js";
import { canManageMembership } from "../services/roles.service.js";
import { importMembers } from "../services/memberImport.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

export const membersRouter = Router();

// Admin/staff/pastor (who can also edit members) see the full record for
// everyone. A family_head sees the full record too, but only for their own
// family — the list they're given is already narrowed to that family, so
// there's no broader exposure. Everyone else — finance, aux_secretary,
// guest_preacher, plain member — sees name, family, and date of birth (needed
// for the Birthdays feature); no phone/email/address/occupation/etc.
function toDirectoryShape(member: IMember & { _id: unknown }) {
  return {
    _id: member._id,
    firstName: member.firstName,
    lastName: member.lastName,
    family: member.family,
    dateOfBirth: member.dateOfBirth,
    status: member.status,
  };
}

const memberBaseSchema = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  phoneNumber: z.string().trim().nullish(),
  email: z.string().trim().email().nullish().or(z.literal("")),
  family: z.enum(CHURCH_FAMILIES).nullish(),
  status: z.enum(MEMBER_STATUSES).optional(),
  gender: z.string().nullish(),
  maritalStatus: z.string().nullish(),
  dateOfBirth: z.string().nullish(),
  occupation: z.string().nullish(),
  address: z.string().nullish(),
  photoUrl: z.string().nullish(),
  churchRole: z.string().nullish(),
  ageGroup: z.enum(AGE_GROUPS).nullish(),
});

// Pastors aren't attached to any of the four families or an age group — everyone else needs both.
const memberSchema = memberBaseSchema.superRefine((data, ctx) => {
  if (data.churchRole !== "Pastor" && !data.family) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Family is required", path: ["family"] });
  }
  if (data.churchRole !== "Pastor" && !data.ageGroup) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Age group is required", path: ["ageGroup"] });
  }
});

membersRouter.get(
  "/",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const canSeeFullRecord = canManageMembership(req.user!.roles) || req.scope!.kind === "family";

    // Auxiliary secretaries need the full roster to pick members into their
    // group (a department roster isn't restricted to one family), so only
    // "none" and "auxiliary" get the unfiltered list; "family" is filtered.
    // A plain member (no elevated/scoped role at all) gets a name+family-only
    // directory of everyone — guest_preacher has no legitimate need to browse
    // members at all, so that's the only case that stays empty.
    let members;
    if (req.scope!.kind === "none" || req.scope!.kind === "auxiliary" || req.scope!.kind === "unscoped_restricted") {
      members = await Member.find().sort({ firstName: 1 });
    } else if (req.scope!.kind === "family") {
      members = await Member.find({ family: req.scope!.family }).sort({ firstName: 1 });
    } else {
      return res.json({ members: [] });
    }

    res.json({ members: canSeeFullRecord ? members : members.map(toDirectoryShape) });
  }),
);

const importSchema = z.object({
  members: z.array(z.record(z.unknown())).min(1, "No rows to upload").max(1000, "Upload 1000 members or fewer at a time"),
});

membersRouter.post(
  "/import",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const result = await importMembers(parsed.data.members);
    res.json(result);
  }),
);

membersRouter.get(
  "/:id",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const member = await Member.findById(req.params.id);
    if (!member) return res.status(404).json({ error: "Member not found" });
    const scope = req.scope!;
    const allowed =
      scope.kind === "none" ||
      scope.kind === "auxiliary" ||
      scope.kind === "unscoped_restricted" ||
      (scope.kind === "family" && member.family === scope.family);
    if (!allowed) return res.status(404).json({ error: "Member not found" });
    const canSeeFullRecord = canManageMembership(req.user!.roles) || scope.kind === "family";
    res.json({ member: canSeeFullRecord ? member : toDirectoryShape(member) });
  }),
);

membersRouter.post(
  "/",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const parsed = memberSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const member = await Member.create(parsed.data);
    res.status(201).json({ member });
  }),
);

membersRouter.patch(
  "/:id",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const parsed = memberBaseSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const member = await Member.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    if (!member) return res.status(404).json({ error: "Member not found" });
    res.json({ member });
  }),
);

membersRouter.delete(
  "/:id",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const member = await Member.findByIdAndDelete(req.params.id);
    if (!member) return res.status(404).json({ error: "Member not found" });
    res.json({ ok: true });
  }),
);
