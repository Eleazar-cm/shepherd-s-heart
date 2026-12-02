import { Profile } from "../models/Profile.js";
import type { IPreachingSchedule } from "../models/PreachingSchedule.js";

export type AssigneeRole = "leader" | "preacher";

export interface Assignee {
  profileId: string;
  roles: AssigneeRole[];
}

/**
 * Resolves a schedule entry's leader/preacher back to real accounts so they can be
 * notified. Guest preachers already carry a direct preacherUserId; everyone else is
 * resolved via the member they were picked from (Profile.memberId). The same person
 * showing up as both leader and preacher collapses into a single entry with both roles.
 */
export async function resolveAssignees(entry: IPreachingSchedule): Promise<Assignee[]> {
  const roleMap = new Map<string, AssigneeRole[]>();

  const addRole = (profileId: string | null, role: AssigneeRole) => {
    if (!profileId) return;
    const roles = roleMap.get(profileId) ?? [];
    if (!roles.includes(role)) roles.push(role);
    roleMap.set(profileId, roles);
  };

  if (entry.leaderMemberId) {
    const leaderProfile = await Profile.findOne({ memberId: entry.leaderMemberId });
    addRole(leaderProfile?._id.toString() ?? null, "leader");
  }

  if (entry.isGuest) {
    addRole(entry.preacherUserId?.toString() ?? null, "preacher");
  } else if (entry.preacherMemberId) {
    const preacherProfile = await Profile.findOne({ memberId: entry.preacherMemberId });
    addRole(preacherProfile?._id.toString() ?? null, "preacher");
  }

  return [...roleMap.entries()].map(([profileId, roles]) => ({ profileId, roles }));
}

export function describeRoles(roles: AssigneeRole[]): string {
  if (roles.includes("leader") && roles.includes("preacher")) return "lead and preach";
  if (roles.includes("leader")) return "lead";
  return "preach";
}
