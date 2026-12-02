import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole, type Role } from "../models/UserRole.js";

const app = createApp();

async function createUser(username: string, role?: Role) {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({ username, pinHash, pinPlaintext: "1234", displayName: username });
  if (role) await UserRole.create({ userId: profile._id, role });
  const login = await request(app).post("/api/auth/login").send({ username, pin: "1234" });
  return { profile, token: login.body.token as string };
}

describe("groups", () => {
  it("admin can create, member cannot", async () => {
    const { token: adminToken } = await createUser("groupadmin", "admin");
    const { token: memberToken } = await createUser("groupmember");

    const created = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Youth Fellowship", service: "general" });
    expect(created.status).toBe(201);

    const forbidden = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ name: "Nope" });
    expect(forbidden.status).toBe(403);

    const list = await request(app).get("/api/groups").set("Authorization", `Bearer ${memberToken}`);
    expect(list.status).toBe(200);
    expect(list.body.groups).toHaveLength(1);
  });

  it("assigns members to a group and computes an attendance summary for the latest event", async () => {
    const { token } = await createUser("groupattendanceadmin", "admin");

    const group = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Choir", service: "general" });
    const groupId = group.body.group._id;

    const memberA = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "A", lastName: "Singer", family: "SHALOM", ageGroup: "adult" });
    const memberB = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "B", lastName: "Singer", family: "SHALOM", ageGroup: "adult" });

    const assign = await request(app)
      .put(`/api/groups/${groupId}/members`)
      .set("Authorization", `Bearer ${token}`)
      .send({ memberIds: [memberA.body.member._id, memberB.body.member._id] });
    expect(assign.status).toBe(200);

    const members = await request(app)
      .get(`/api/groups/${groupId}/members`)
      .set("Authorization", `Bearer ${token}`);
    expect(members.body.memberIds).toHaveLength(2);

    const event = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Sunday Service", startTime: new Date().toISOString() });

    await request(app)
      .post(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${token}`)
      .send({ marks: [{ memberId: memberA.body.member._id, present: true }, { memberId: memberB.body.member._id, present: false }] });

    const summary = await request(app)
      .get("/api/groups/attendance-summary")
      .set("Authorization", `Bearer ${token}`);
    expect(summary.status).toBe(200);
    expect(summary.body.event.title).toBe("Sunday Service");
    const choir = summary.body.groups.find((g: { name: string }) => g.name === "Choir");
    expect(choir).toMatchObject({ totalMembers: 2, present: 1, absent: 1 });

    const memberships = await request(app)
      .get("/api/groups/memberships")
      .set("Authorization", `Bearer ${token}`);
    expect(memberships.status).toBe(200);
    expect(memberships.body.memberships).toHaveLength(2);
    expect(memberships.body.memberships[0]).toMatchObject({ groupId, groupName: "Choir" });
  });

  it("requires a valid service value", async () => {
    const { token } = await createUser("groupserviceadmin", "admin");

    const missingService = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "No Service" });
    expect(missingService.status).toBe(400);

    const invalidService = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Bad Service", service: "sunday_night" });
    expect(invalidService.status).toBe(400);

    const valid = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Youth Choir", service: "youth_service" });
    expect(valid.status).toBe(201);
    expect(valid.body.group.service).toBe("youth_service");
  });
});

describe("events + attendance", () => {
  it("creates an event and records attendance", async () => {
    const { token } = await createUser("eventadmin", "admin");

    const event = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Sunday Service", startTime: new Date().toISOString() });
    expect(event.status).toBe(201);

    const memberRes = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "Ama", lastName: "Boateng", family: "JIREH", ageGroup: "adult" });
    const memberId = memberRes.body.member._id;

    const attendance = await request(app)
      .post(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${token}`)
      .send({ marks: [{ memberId, present: true }] });
    expect(attendance.status).toBe(200);

    const list = await request(app)
      .get(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${token}`);
    expect(list.body.attendance).toHaveLength(1);
  });

  it("rejects marking attendance for an event whose date hasn't arrived yet", async () => {
    const { token } = await createUser("futureeventadmin", "admin");

    const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const event = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Next Week's Service", startTime: futureDate.toISOString() });
    expect(event.status).toBe(201);

    const memberRes = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "Kojo", lastName: "Mensah", family: "JIREH", ageGroup: "adult" });

    const attendance = await request(app)
      .post(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${token}`)
      .send({ marks: [{ memberId: memberRes.body.member._id, present: true }] });
    expect(attendance.status).toBe(403);

    const list = await request(app)
      .get(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${token}`);
    expect(list.body.attendance).toHaveLength(0);
  });

  it("aggregates attendance into a weekly report", async () => {
    const { token } = await createUser("weeklyadmin", "admin");

    const memberA = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "A", lastName: "One", family: "JIREH", ageGroup: "adult" });
    const memberB = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "B", lastName: "Two", family: "JIREH", ageGroup: "adult" });

    const event = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "This Week's Service", startTime: new Date().toISOString() });

    await request(app)
      .post(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        marks: [
          { memberId: memberA.body.member._id, present: true },
          { memberId: memberB.body.member._id, present: false },
        ],
      });

    const report = await request(app)
      .get("/api/events/weekly-report?weeks=2")
      .set("Authorization", `Bearer ${token}`);
    expect(report.status).toBe(200);
    expect(report.body.weeks).toHaveLength(2);
    const thisWeek = report.body.weeks[report.body.weeks.length - 1];
    expect(thisWeek.events).toBe(1);
    expect(thisWeek.present).toBe(1);
  });
});

describe("finance", () => {
  it("gates ledger writes behind canManageChurchData", async () => {
    const { token: adminToken } = await createUser("financeadmin", "admin");
    const { token: memberToken } = await createUser("financemember");

    const created = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amount: 100, streamType: "Offering" });
    expect(created.status).toBe(201);

    const forbidden = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ amount: 100, streamType: "Offering" });
    expect(forbidden.status).toBe(403);
  });

  it("records an expense entry and requires a category instead of a stream", async () => {
    const { token } = await createUser("financeexpenseadmin", "admin");

    const missingCategory = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 50, type: "expense" });
    expect(missingCategory.status).toBe(400);

    const created = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 50, type: "expense", expenseCategory: "Utilities", description: "Electricity bill" });
    expect(created.status).toBe(201);
    expect(created.body.entry).toMatchObject({ type: "expense", expenseCategory: "Utilities", streamType: null });

    const list = await request(app).get("/api/finance/ledger").set("Authorization", `Bearer ${token}`);
    const entry = list.body.entries.find((e: { _id: string }) => e._id === created.body.entry._id);
    expect(entry).toMatchObject({ type: "expense", expenseCategory: "Utilities" });
  });
});

describe("liturgy", () => {
  it("upserts a yearly theme by year", async () => {
    const { token } = await createUser("pastoruser", "pastor");

    const first = await request(app)
      .put("/api/liturgy/themes")
      .set("Authorization", `Bearer ${token}`)
      .send({ year: 2026, theme: "Year of Growth" });
    expect(first.status).toBe(200);

    const updated = await request(app)
      .put("/api/liturgy/themes")
      .set("Authorization", `Bearer ${token}`)
      .send({ year: 2026, theme: "Year of Growth (revised)" });
    expect(updated.status).toBe(200);

    const list = await request(app).get("/api/liturgy/themes").set("Authorization", `Bearer ${token}`);
    expect(list.body.themes).toHaveLength(1);
    expect(list.body.themes[0].theme).toBe("Year of Growth (revised)");
  });

  it("creates a linked event for a scheduled sermon, keeps it in sync, and cascades on delete", async () => {
    const { token } = await createUser("preachingpastor", "pastor");

    const created = await request(app)
      .post("/api/liturgy/preaching-schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({
        serviceDate: new Date().toISOString(),
        audience: "main_service",
        serviceLabel: "Sunday 1st",
        topic: "Favoured To Serve",
        scripture: "Exodus 2:3",
        preacherName: "Rev Alfred",
        leader: "Bridget Ahiahornu",
      });
    expect(created.status).toBe(201);
    const entryId = created.body.entry._id;
    const eventId = created.body.entry.eventId;
    expect(eventId).toBeTruthy();

    const events = await request(app).get("/api/events").set("Authorization", `Bearer ${token}`);
    const linkedEvent = events.body.events.find((e: { _id: string }) => e._id === eventId);
    expect(linkedEvent).toMatchObject({
      title: "Sunday 1st: Favoured To Serve",
      category: "Preaching",
      leader: "Bridget Ahiahornu",
    });

    const updated = await request(app)
      .patch(`/api/liturgy/preaching-schedule/${entryId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ topic: "Favoured To Serve (updated)" });
    expect(updated.status).toBe(200);

    const eventsAfterUpdate = await request(app).get("/api/events").set("Authorization", `Bearer ${token}`);
    const updatedEvent = eventsAfterUpdate.body.events.find((e: { _id: string }) => e._id === eventId);
    expect(updatedEvent.title).toBe("Sunday 1st: Favoured To Serve (updated)");

    const memberRes = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "Sermon", lastName: "Attendee", family: "JIREH", ageGroup: "adult" });
    await request(app)
      .post(`/api/events/${eventId}/attendance`)
      .set("Authorization", `Bearer ${token}`)
      .send({ marks: [{ memberId: memberRes.body.member._id, present: true }] });

    const removed = await request(app)
      .delete(`/api/liturgy/preaching-schedule/${entryId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(removed.status).toBe(200);

    const eventsAfterDelete = await request(app).get("/api/events").set("Authorization", `Bearer ${token}`);
    expect(eventsAfterDelete.body.events.find((e: { _id: string }) => e._id === eventId)).toBeUndefined();

    const attendanceAfterDelete = await request(app)
      .get("/api/events/attendance")
      .set("Authorization", `Bearer ${token}`);
    expect(attendanceAfterDelete.body.attendance.find((a: { eventId: string }) => a.eventId === eventId)).toBeUndefined();
  });
});

describe("member family and age group requirements", () => {
  it("requires a family and age group unless the church role is Pastor", async () => {
    const { token } = await createUser("memberfamilyadmin", "admin");

    const missingFamily = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "No", lastName: "Family", ageGroup: "adult" });
    expect(missingFamily.status).toBe(400);

    const missingAgeGroup = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "No", lastName: "AgeGroup", family: "JIREH" });
    expect(missingAgeGroup.status).toBe(400);

    const pastorWithoutEither = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "Head", lastName: "Pastor", churchRole: "Pastor" });
    expect(pastorWithoutEither.status).toBe(201);
    expect(pastorWithoutEither.body.member.family).toBeNull();
    expect(pastorWithoutEither.body.member.ageGroup).toBeNull();

    const withBoth = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "Regular", lastName: "Member", family: "JIREH", ageGroup: "adult" });
    expect(withBoth.status).toBe(201);
    expect(withBoth.body.member.family).toBe("JIREH");
    expect(withBoth.body.member.ageGroup).toBe("adult");
  });
});

describe("notifications", () => {
  it("only returns the caller's own notifications", async () => {
    const { profile: userA, token: tokenA } = await createUser("notifuserA");
    await createUser("notifuserB");

    const { Notification } = await import("../models/Notification.js");
    await Notification.create({ userId: userA._id, title: "Hello A" });

    const res = await request(app).get("/api/notifications").set("Authorization", `Bearer ${tokenA}`);
    expect(res.body.notifications).toHaveLength(1);

    const markRead = await request(app)
      .patch("/api/notifications/mark-all-read")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(markRead.status).toBe(200);
  });
});

describe("admin routes", () => {
  beforeEach(async () => {});

  it("lets admin create a user and list pins, non-admin is forbidden", async () => {
    const { token: adminToken } = await createUser("superadmin", "admin");
    const { token: memberToken } = await createUser("plainuser");

    const create = await request(app)
      .post("/api/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ username: "newstaff", pin: "5555", role: "staff" });
    expect(create.status).toBe(201);

    const pins = await request(app).get("/api/admin/users/pins").set("Authorization", `Bearer ${adminToken}`);
    expect(pins.status).toBe(200);
    expect(pins.body.pins.some((p: { pin: string }) => p.pin === "5555")).toBe(true);

    const forbidden = await request(app).get("/api/admin/users").set("Authorization", `Bearer ${memberToken}`);
    expect(forbidden.status).toBe(403);
  });

  it("admin cannot delete their own account", async () => {
    const { profile, token } = await createUser("selfdelete", "admin");
    const res = await request(app).delete(`/api/admin/users/${profile._id}`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(400);
  });
});
