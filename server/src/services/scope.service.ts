import { Types } from "mongoose";
import type { AuthedUser } from "../middleware/requireAuth.js";
import { CHURCH_FAMILIES } from "../models/Member.js";
import { FamilyHead } from "../models/FamilyHead.js";
import { AuxiliarySecretary, AUXILIARY_GROUPS } from "../models/AuxiliarySecretary.js";
import { Group } from "../models/Group.js";
import { PreachingSchedule } from "../models/PreachingSchedule.js";

export type ScopeContext =
  | { kind: "none" }
  | { kind: "family"; family: (typeof CHURCH_FAMILIES)[number] }
  | { kind: "auxiliary"; auxiliary: (typeof AUXILIARY_GROUPS)[number]; groupId: Types.ObjectId | null }
  | { kind: "guest_preacher"; scheduleId: Types.ObjectId; serviceDate: Date }
  | { kind: "unscoped_restricted" };

export async function getScopeContext(user: AuthedUser): Promise<ScopeContext> {
  if (user.roles.some((r) => ["admin", "staff", "pastor", "finance"].includes(r))) {
    return { kind: "none" };
  }

  if (user.roles.includes("family_head")) {
    const assignment = await FamilyHead.findOne({ userId: user.id });
    if (!assignment) return { kind: "unscoped_restricted" };
    return { kind: "family", family: assignment.family };
  }

  if (user.roles.includes("aux_secretary")) {
    const assignment = await AuxiliarySecretary.findOne({ userId: user.id });
    if (!assignment) return { kind: "unscoped_restricted" };
    const group = await Group.findOne({ auxiliary: assignment.auxiliary });
    return { kind: "auxiliary", auxiliary: assignment.auxiliary, groupId: group?._id ?? null };
  }

  if (user.roles.includes("guest_preacher")) {
    const entry = await PreachingSchedule.findOne({ preacherUserId: user.id, isGuest: true }).sort({ serviceDate: -1 });
    if (!entry) return { kind: "unscoped_restricted" };
    return { kind: "guest_preacher", scheduleId: entry._id, serviceDate: entry.serviceDate };
  }

  return { kind: "unscoped_restricted" };
}
