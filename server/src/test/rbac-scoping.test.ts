import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole, type Role } from "../models/UserRole.js";
import { FamilyHead } from "../models/FamilyHead.js";
import { AuxiliarySecretary } from "../models/AuxiliarySecretary.js";
import { PreachingSchedule } from "../models/PreachingSchedule.js";

const app = createApp();

async function createUser(username: string, role: Role) {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({ username, pinHash, pinPlaintext: "1234", displayName: username });
  await UserRole.create({ userId: profile._id, role });
  const login = await request(app).post("/api/auth/login").send({ username, pin: "1234" });
  return { profile, token: login.body.token as string };
}

describe("family_head scoping", () => {
  it("sees and marks attendance only for their own family", async () => {
    const { token: adminToken } = await createUser("rbacadmin1", "admin");
    const { profile: headProfile, token: headToken } = await createUser("shalomhead", "family_head");
    await FamilyHead.create({ userId: headProfile._id, family: "SHALOM" });

    const memberA = await request(app).post("/api/members").set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "A", lastName: "Shalom", family: "SHALOM", ageGroup: "adult" });
    const memberB = await request(app).post("/api/members").set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "B", lastName: "Shalom", family: "SHALOM", ageGroup: "adult" });
    const memberC = await request(app).post("/api/members").set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "C", lastName: "Jireh", family: "JIREH", ageGroup: "adult" });

    const list = await request(app).get("/api/members").set("Authorization", `Bearer ${headToken}`);
    expect(list.status).toBe(200);
    expect(list.body.members).toHaveLength(2);
    expect(list.body.members.every((m: { family: string }) => m.family === "SHALOM")).toBe(true);

    const jirehDetail = await request(app)
      .get(`/api/members/${memberC.body.member._id}`)
      .set("Authorization", `Bearer ${headToken}`);
    expect(jirehDetail.status).toBe(404);

    const event = await request(app).post("/api/events").set("Authorization", `Bearer ${adminToken}`)
      .send({ title: "Sunday Service", startTime: new Date().toISOString() });

    const validMarks = await request(app)
      .post(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${headToken}`)
      .send({ marks: [{ memberId: memberA.body.member._id, present: true }, { memberId: memberB.body.member._id, present: false }] });
    expect(validMarks.status).toBe(200);

    const invalidMarks = await request(app)
      .post(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${headToken}`)
      .send({ marks: [{ memberId: memberC.body.member._id, present: true }] });
    expect(invalidMarks.status).toBe(403);
  });

  it("may record income only as a Contribution, nothing else", async () => {
    const { token: headToken } = await createUser("financehead", "family_head");

    const allowed = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${headToken}`)
      .send({ amount: 20, type: "income", streamType: "Contribution" });
    expect(allowed.status).toBe(201);

    const wrongStream = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${headToken}`)
      .send({ amount: 20, type: "income", streamType: "Welfare" });
    expect(wrongStream.status).toBe(403);

    const expenseAttempt = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${headToken}`)
      .send({ amount: 20, type: "expense", expenseCategory: "Utilities" });
    expect(expenseAttempt.status).toBe(403);
  });
});

describe("aux_secretary scoping", () => {
  it("manages the roster only for their own auxiliary group", async () => {
    const { token: adminToken } = await createUser("rbacadmin2", "admin");
    const { profile: secProfile, token: secToken } = await createUser("choirsec", "aux_secretary");
    await AuxiliarySecretary.create({ userId: secProfile._id, auxiliary: "choir" });

    const choirGroup = await request(app).post("/api/groups").set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Choir", auxiliary: "choir", service: "general" });
    const mediaGroup = await request(app).post("/api/groups").set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Media & Publicity", auxiliary: "media_publicity", service: "general" });

    const member = await request(app).post("/api/members").set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "Kwame", lastName: "Youth", family: "SHALOM", ageGroup: "youth" });

    const ownGroupWrite = await request(app)
      .put(`/api/groups/${choirGroup.body.group._id}/members`)
      .set("Authorization", `Bearer ${secToken}`)
      .send({ memberIds: [member.body.member._id] });
    expect(ownGroupWrite.status).toBe(200);

    const ownGroupRead = await request(app)
      .get(`/api/groups/${choirGroup.body.group._id}/members`)
      .set("Authorization", `Bearer ${secToken}`);
    expect(ownGroupRead.status).toBe(200);
    expect(ownGroupRead.body.memberIds).toHaveLength(1);

    const otherGroupWrite = await request(app)
      .put(`/api/groups/${mediaGroup.body.group._id}/members`)
      .set("Authorization", `Bearer ${secToken}`)
      .send({ memberIds: [member.body.member._id] });
    expect(otherGroupWrite.status).toBe(403);

    const otherGroupRead = await request(app)
      .get(`/api/groups/${mediaGroup.body.group._id}/members`)
      .set("Authorization", `Bearer ${secToken}`);
    expect(otherGroupRead.status).toBe(403);
  });

  it("may edit their own group's day-to-day info, but not reclassify it or touch other groups", async () => {
    const { token: adminToken } = await createUser("rbacadmin3", "admin");
    const { profile: secProfile, token: secToken } = await createUser("choirsec2", "aux_secretary");
    await AuxiliarySecretary.create({ userId: secProfile._id, auxiliary: "choir" });

    const choirGroup = await request(app).post("/api/groups").set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Choir", auxiliary: "choir", service: "general" });
    const mediaGroup = await request(app).post("/api/groups").set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Media & Publicity", auxiliary: "media_publicity", service: "general" });

    const ownGroupEdit = await request(app)
      .patch(`/api/groups/${choirGroup.body.group._id}`)
      .set("Authorization", `Bearer ${secToken}`)
      .send({ meetingDay: "Wednesdays", meetingTime: "6:00 PM", location: "Main hall", leader: "Kwame", description: "Choir rehearsal" });
    expect(ownGroupEdit.status).toBe(200);
    expect(ownGroupEdit.body.group.meetingDay).toBe("Wednesdays");

    const reclassifyAttempt = await request(app)
      .patch(`/api/groups/${choirGroup.body.group._id}`)
      .set("Authorization", `Bearer ${secToken}`)
      .send({ name: "New Choir Name" });
    expect(reclassifyAttempt.status).toBe(400);

    const otherGroupEdit = await request(app)
      .patch(`/api/groups/${mediaGroup.body.group._id}`)
      .set("Authorization", `Bearer ${secToken}`)
      .send({ meetingDay: "Fridays" });
    expect(otherGroupEdit.status).toBe(403);

    const deleteAttempt = await request(app)
      .delete(`/api/groups/${choirGroup.body.group._id}`)
      .set("Authorization", `Bearer ${secToken}`);
    expect(deleteAttempt.status).toBe(403);
  });

  it("may record income only in Pledge/Pastor's Appreciation/Welfare/Donation, nothing else", async () => {
    const { token: secToken } = await createUser("finauxsec", "aux_secretary");

    const allowed = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${secToken}`)
      .send({ amount: 20, type: "income", streamType: "Welfare" });
    expect(allowed.status).toBe(201);

    const wrongStream = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${secToken}`)
      .send({ amount: 20, type: "income", streamType: "Tithe" });
    expect(wrongStream.status).toBe(403);

    const expenseAttempt = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${secToken}`)
      .send({ amount: 20, type: "expense", expenseCategory: "Utilities" });
    expect(expenseAttempt.status).toBe(403);
  });
});

describe("media_publicity auxiliary secretary — Documents & Media access", () => {
  it("may read and upload to the media library, but only delete their own uploads", async () => {
    const { token: adminToken } = await createUser("rbacadmin4", "admin");
    const { profile: mediaProfile, token: mediaToken } = await createUser("mediasec1", "aux_secretary");
    await AuxiliarySecretary.create({ userId: mediaProfile._id, auxiliary: "media_publicity" });
    const { profile: choirProfile, token: choirToken } = await createUser("choirsec3", "aux_secretary");
    await AuxiliarySecretary.create({ userId: choirProfile._id, auxiliary: "choir" });

    const mediaRead = await request(app).get("/api/media-documents").set("Authorization", `Bearer ${mediaToken}`);
    expect(mediaRead.status).toBe(200);

    const choirRead = await request(app).get("/api/media-documents").set("Authorization", `Bearer ${choirToken}`);
    expect(choirRead.status).toBe(403);

    const upload = await request(app)
      .post("/api/media-documents")
      .set("Authorization", `Bearer ${mediaToken}`)
      .send({ title: "Sunday Promo", category: "Other", type: "video", externalUrl: "https://youtube.com/watch?v=abc" });
    expect(upload.status).toBe(201);
    const docId = upload.body.document._id;

    const choirUploadAttempt = await request(app)
      .post("/api/media-documents")
      .set("Authorization", `Bearer ${choirToken}`)
      .send({ title: "Nope", category: "Other", type: "video", externalUrl: "https://youtube.com/watch?v=xyz" });
    expect(choirUploadAttempt.status).toBe(403);

    const adminUpload = await request(app)
      .post("/api/media-documents")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ title: "Staff Upload", category: "Other", type: "video", externalUrl: "https://youtube.com/watch?v=def" });
    const adminDocId = adminUpload.body.document._id;

    const deleteOthersAttempt = await request(app)
      .delete(`/api/media-documents/${adminDocId}`)
      .set("Authorization", `Bearer ${mediaToken}`);
    expect(deleteOthersAttempt.status).toBe(403);

    const deleteOwnUpload = await request(app)
      .delete(`/api/media-documents/${docId}`)
      .set("Authorization", `Bearer ${mediaToken}`);
    expect(deleteOwnUpload.status).toBe(200);
  });
});

describe("media_publicity role (dedicated, not via aux_secretary)", () => {
  it("gets Documents & Media read/write access but no Groups/Members/Finance write access", async () => {
    const { token } = await createUser("mediarole1", "media_publicity");

    const mediaRead = await request(app).get("/api/media-documents").set("Authorization", `Bearer ${token}`);
    expect(mediaRead.status).toBe(200);

    const upload = await request(app)
      .post("/api/media-documents")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Promo Reel", category: "Other", type: "video", externalUrl: "https://youtube.com/watch?v=reel" });
    expect(upload.status).toBe(201);

    const groupsRead = await request(app).get("/api/groups").set("Authorization", `Bearer ${token}`);
    expect(groupsRead.status).toBe(200);

    const groupCreateAttempt = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Nope", service: "general" });
    expect(groupCreateAttempt.status).toBe(403);

    const memberCreateAttempt = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "X", lastName: "Y", family: "SHALOM" });
    expect(memberCreateAttempt.status).toBe(403);

    const financeWriteAttempt = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 20, streamType: "Offering" });
    expect(financeWriteAttempt.status).toBe(403);

    const eventsRead = await request(app).get("/api/events").set("Authorization", `Bearer ${token}`);
    expect(eventsRead.status).toBe(200);
  });
});

describe("guest_preacher timed access", () => {
  it("uploads sermon material only for their own slot, before the service date", async () => {
    const { profile: preacherProfile, token: preacherToken } = await createUser("guestpreacher1", "guest_preacher");
    const { token: otherPreacherToken } = await createUser("guestpreacher2", "guest_preacher");

    const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const upcoming = await PreachingSchedule.create({
      serviceDate: futureDate,
      topic: "Future Sermon",
      preacherName: "Guest One",
      preacherUserId: preacherProfile._id,
      isGuest: true,
    });

    const ownUpload = await request(app)
      .post(`/api/sermon-materials/${upcoming._id}`)
      .set("Authorization", `Bearer ${preacherToken}`)
      .attach("file", Buffer.from("%PDF-1.4 test"), { filename: "notes.pdf", contentType: "application/pdf" });
    expect(ownUpload.status).toBe(201);

    const refreshed = await PreachingSchedule.findById(upcoming._id);
    expect(refreshed?.materialUrl).toBeTruthy();

    const wrongPreacherUpload = await request(app)
      .post(`/api/sermon-materials/${upcoming._id}`)
      .set("Authorization", `Bearer ${otherPreacherToken}`)
      .attach("file", Buffer.from("%PDF-1.4 test"), { filename: "notes.pdf", contentType: "application/pdf" });
    expect(wrongPreacherUpload.status).toBe(403);

    const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const past = await PreachingSchedule.create({
      serviceDate: pastDate,
      topic: "Past Sermon",
      preacherName: "Guest One",
      preacherUserId: preacherProfile._id,
      isGuest: true,
    });

    const expiredUpload = await request(app)
      .post(`/api/sermon-materials/${past._id}`)
      .set("Authorization", `Bearer ${preacherToken}`)
      .attach("file", Buffer.from("%PDF-1.4 test"), { filename: "notes.pdf", contentType: "application/pdf" });
    expect(expiredUpload.status).toBe(403);
  });
});

describe("pastor finance read-only", () => {
  it("can read the ledger but not write to it", async () => {
    const { token } = await createUser("rbacpastor1", "pastor");

    const read = await request(app).get("/api/finance/ledger").set("Authorization", `Bearer ${token}`);
    expect(read.status).toBe(200);

    const write = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 50, streamType: "Offering" });
    expect(write.status).toBe(403);
  });
});

describe("finance write restrictions", () => {
  it("keeps events/attendance/finance-ledger writes but loses members/groups/services writes", async () => {
    const { token } = await createUser("rbacfinance1", "finance");

    const memberDenied = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "X", lastName: "Y", family: "SHALOM" });
    expect(memberDenied.status).toBe(403);

    const groupDenied = await request(app)
      .post("/api/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Nope" });
    expect(groupDenied.status).toBe(403);

    const serviceDenied = await request(app)
      .post("/api/services")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Nope", dayOfWeek: 0, time: "08:00" });
    expect(serviceDenied.status).toBe(403);

    const event = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Finance Test Event", startTime: new Date().toISOString() });
    expect(event.status).toBe(201);

    const attendance = await request(app)
      .post(`/api/events/${event.body.event._id}/attendance`)
      .set("Authorization", `Bearer ${token}`)
      .send({ marks: [] });
    expect(attendance.status).toBe(200);

    const ledger = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 100, streamType: "Offering" });
    expect(ledger.status).toBe(201);
  });
});

describe("staff finance access (regression guard)", () => {
  it("keeps finance-ledger write access", async () => {
    const { token } = await createUser("rbacstaff1", "staff");

    const res = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${token}`)
      .send({ amount: 25, streamType: "Tithe" });
    expect(res.status).toBe(201);
  });
});

describe("restricted staff/finance streams (Pledge/Pastor's Appreciation/Welfare/Contribution/Others)", () => {
  it("blocks staff and finance from recording, editing, deleting, or seeing the reserved streams — but not admin", async () => {
    const { token: adminToken } = await createUser("rbacadmin5", "admin");
    const { token: staffToken } = await createUser("rbacstaff2", "staff");
    const { token: financeToken } = await createUser("rbacfinance2", "finance");

    const streamBlocked = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ amount: 20, type: "income", streamType: "Pledge" });
    expect(streamBlocked.status).toBe(403);

    const streamBlocked2 = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${financeToken}`)
      .send({ amount: 20, type: "income", streamType: "Contribution" });
    expect(streamBlocked2.status).toBe(403);

    const allowedStream = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ amount: 20, type: "income", streamType: "Tithe" });
    expect(allowedStream.status).toBe(201);

    const adminRestrictedEntry = await request(app)
      .post("/api/finance/ledger")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amount: 20, type: "income", streamType: "Welfare" });
    expect(adminRestrictedEntry.status).toBe(201);
    const restrictedEntryId = adminRestrictedEntry.body.entry._id;

    const staffList = await request(app).get("/api/finance/ledger").set("Authorization", `Bearer ${staffToken}`);
    expect(staffList.status).toBe(200);
    expect(staffList.body.entries.some((e: { streamType: string }) => e.streamType === "Welfare")).toBe(false);
    expect(staffList.body.entries.some((e: { streamType: string }) => e.streamType === "Tithe")).toBe(true);

    const adminList = await request(app).get("/api/finance/ledger").set("Authorization", `Bearer ${adminToken}`);
    expect(adminList.body.entries.some((e: { streamType: string }) => e.streamType === "Welfare")).toBe(true);

    const staffEditAttempt = await request(app)
      .patch(`/api/finance/ledger/${restrictedEntryId}`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ amount: 99 });
    expect(staffEditAttempt.status).toBe(403);

    const staffDeleteAttempt = await request(app)
      .delete(`/api/finance/ledger/${restrictedEntryId}`)
      .set("Authorization", `Bearer ${staffToken}`);
    expect(staffDeleteAttempt.status).toBe(403);

    const adminEditAttempt = await request(app)
      .patch(`/api/finance/ledger/${restrictedEntryId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amount: 30 });
    expect(adminEditAttempt.status).toBe(200);
  });
});
