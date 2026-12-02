import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole, type Role } from "../models/UserRole.js";
import { Member } from "../models/Member.js";
import { Notification } from "../models/Notification.js";

const app = createApp();

async function createUser(username: string, role?: Role) {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({ username, pinHash, pinPlaintext: "1234", displayName: username });
  if (role) await UserRole.create({ userId: profile._id, role });
  const login = await request(app).post("/api/auth/login").send({ username, pin: "1234" });
  return { profile, token: login.body.token as string };
}

describe("account linking to members", () => {
  it("links a new account to a member and rejects double-linking the same member", async () => {
    const { token: adminToken } = await createUser("linkadmin", "admin");
    const member = await Member.create({
      firstName: "Ama", lastName: "Boateng", family: "SHALOM", status: "Active", ageGroup: "adult",
    });

    const created = await request(app)
      .post("/api/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ username: "ama.boateng", pin: "1234", displayName: "Ama Boateng", memberId: member._id.toString() });
    expect(created.status).toBe(201);

    const profile = await Profile.findOne({ username: "ama.boateng" });
    expect(profile?.memberId?.toString()).toBe(member._id.toString());

    const duplicate = await request(app)
      .post("/api/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ username: "ama.boateng2", pin: "1234", memberId: member._id.toString() });
    expect(duplicate.status).toBe(400);
  });
});

describe("preaching schedule assignment notifications", () => {
  it("notifies the linked leader/preacher immediately, and only re-notifies on a real reassignment", async () => {
    const { token: adminToken } = await createUser("liturgyadmin", "admin");

    const leaderMember = await Member.create({
      firstName: "Kwesi", lastName: "Leader", family: "SHALOM", status: "Active", ageGroup: "adult",
    });
    const { profile: leaderProfile } = await createUser("kwesi.leader");
    await Profile.findByIdAndUpdate(leaderProfile._id, { memberId: leaderMember._id });

    const preacherMember = await Member.create({
      firstName: "Efua", lastName: "Preacher", family: "JIREH", status: "Active", ageGroup: "adult",
    });
    const { profile: preacherProfile } = await createUser("efua.preacher");
    await Profile.findByIdAndUpdate(preacherProfile._id, { memberId: preacherMember._id });

    const created = await request(app)
      .post("/api/liturgy/preaching-schedule")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        serviceDate: new Date().toISOString(),
        audience: "youth_service",
        topic: "Faith That Works",
        preacherName: "Efua Preacher",
        preacherMemberId: preacherMember._id.toString(),
        leaderMemberId: leaderMember._id.toString(),
        leader: "Kwesi Leader",
      });
    expect(created.status).toBe(201);
    const entryId = created.body.entry._id;

    const leaderNotifs = await Notification.find({ userId: leaderProfile._id });
    expect(leaderNotifs).toHaveLength(1);
    expect(leaderNotifs[0].category).toBe("preaching");

    const preacherNotifs = await Notification.find({ userId: preacherProfile._id });
    expect(preacherNotifs).toHaveLength(1);

    // An unrelated edit (just the topic) shouldn't re-notify anyone.
    await request(app)
      .patch(`/api/liturgy/preaching-schedule/${entryId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ topic: "Faith That Works (updated)" });

    const leaderNotifsAfterEdit = await Notification.find({ userId: leaderProfile._id });
    expect(leaderNotifsAfterEdit).toHaveLength(1);

    // Reassigning the leader should notify the NEW person without re-notifying the old one.
    const newLeaderMember = await Member.create({
      firstName: "Yaw", lastName: "NewLeader", family: "RAPHA", status: "Active", ageGroup: "adult",
    });
    const { profile: newLeaderProfile } = await createUser("yaw.newleader");
    await Profile.findByIdAndUpdate(newLeaderProfile._id, { memberId: newLeaderMember._id });

    await request(app)
      .patch(`/api/liturgy/preaching-schedule/${entryId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ leaderMemberId: newLeaderMember._id.toString(), leader: "Yaw NewLeader" });

    const oldLeaderNotifsFinal = await Notification.find({ userId: leaderProfile._id });
    expect(oldLeaderNotifsFinal).toHaveLength(1);

    const newLeaderNotifs = await Notification.find({ userId: newLeaderProfile._id });
    expect(newLeaderNotifs).toHaveLength(1);
  });
});
