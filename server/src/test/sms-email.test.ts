import { describe, it, expect, vi, afterEach } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { Profile } from "../models/Profile.js";
import { UserRole, type Role } from "../models/UserRole.js";
import { FamilyHead } from "../models/FamilyHead.js";
import { Member } from "../models/Member.js";
import { SmsBroadcast } from "../models/SmsBroadcast.js";
import { normalizePhoneNumber } from "../services/sms.service.js";

const app = createApp();

async function createUser(username: string, role?: Role) {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({ username, pinHash, displayName: username });
  if (role) await UserRole.create({ userId: profile._id, role });
  const login = await request(app).post("/api/auth/login").send({ username, pin: "1234" });
  return { profile, token: login.body.token as string };
}

afterEach(() => {
  vi.restoreAllMocks();
  env.ARKESEL_API_KEY = undefined;
  env.ARKESEL_SANDBOX = false;
});

describe("normalizePhoneNumber", () => {
  it("normalizes Ghana local and international formats", () => {
    expect(normalizePhoneNumber("024 412 3456")).toBe("+233244123456");
    expect(normalizePhoneNumber("233244123456")).toBe("+233244123456");
    expect(normalizePhoneNumber("+233501234567")).toBe("+233501234567");
    expect(normalizePhoneNumber("123")).toBeNull();
    expect(normalizePhoneNumber("")).toBeNull();
  });
});

describe("sms & email broadcast RBAC and delivery", () => {
  it("denies finance, aux_secretary, and plain member from /api/sms/status", async () => {
    const { token: financeToken } = await createUser("smsfin", "finance");
    const { token: auxToken } = await createUser("smsaux", "aux_secretary");
    const { token: memberToken } = await createUser("smsmem");

    for (const token of [financeToken, auxToken, memberToken]) {
      const res = await request(app).get("/api/sms/status").set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(403);
    }
  });

  it("returns 503 when ARKESEL_API_KEY is missing without faking history", async () => {
    const { token } = await createUser("smsadmin1", "admin");
    await Member.create({
      firstName: "Grace",
      lastName: "Mensah",
      family: "SHALOM",
      ageGroup: "adult",
      phoneNumber: "0244000001",
    });

    const res = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ audience: "all", message: "Service starts at 8am" });

    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/ARKESEL_API_KEY/i);
    expect(await SmsBroadcast.countDocuments()).toBe(0);
  });

  it("dispatches deduplicated normalized recipients via Arkesel and persists history", async () => {
    env.ARKESEL_API_KEY = "test-arkesel-key";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("balance-details")) {
        return new Response(JSON.stringify({ status: "success", data: { sms_balance: "450" } }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: "success", data: [{ id: "batch-123" }] }), { status: 200 });
    });

    const { token } = await createUser("smsadmin2", "admin");
    await Member.create([
      { firstName: "A", lastName: "One", family: "SHALOM", ageGroup: "adult", phoneNumber: "0244111111" },
      { firstName: "B", lastName: "Two", family: "JIREH", ageGroup: "adult", phoneNumber: "+233244111111" }, // duplicate
      { firstName: "C", lastName: "Three", family: "RAPHA", ageGroup: "adult", phoneNumber: "0502222222" },
      { firstName: "D", lastName: "Old", family: "SHALOM", ageGroup: "adult", phoneNumber: "0244333333", status: "Removed" },
    ]);

    const sendRes = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ audience: "all", message: "Midweek prayer tonight" });

    expect(sendRes.status).toBe(201);
    expect(sendRes.body.broadcast.status).toBe("queued");
    expect(sendRes.body.broadcast.deliveredCount).toBe(0);
    expect(sendRes.body.broadcast.providerBatchId).toBe("batch-123");
    expect(sendRes.body.broadcast.providerMessageIds).toEqual(["batch-123"]);
    expect(sendRes.body.balance).toBe(450);

    const smsCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/sms/send"));
    expect(smsCall).toBeDefined();
    const sentBody = JSON.parse(String((smsCall![1] as RequestInit).body));
    expect(sentBody.recipients).toEqual(["+233244111111", "+233502222222"]);

    const statusRes = await request(app).get("/api/sms/status").set("Authorization", `Bearer ${token}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.configured).toBe(true);
    expect(statusRes.body.history).toHaveLength(1);
    expect(statusRes.body.history[0].status).toBe("queued");
    expect(statusRes.body.stats.sent).toBe(0);
    expect(statusRes.body.stats.pending).toBe(2);
    expect(statusRes.body.stats.successRate).toBe(0);
  });

  it("sends SMS to one selected member when memberIds is given", async () => {
    env.ARKESEL_API_KEY = "test-arkesel-key";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("balance-details")) {
        return new Response(JSON.stringify({ status: "success", data: { sms_balance: "450" } }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: "success", data: [{ id: "one-batch" }] }), { status: 200 });
    });

    const { token } = await createUser("smsadmin4", "admin");
    const [one, two] = await Member.create([
      { firstName: "One", lastName: "Selected", family: "SHALOM", ageGroup: "adult", phoneNumber: "0244777777" },
      { firstName: "Two", lastName: "Other", family: "JIREH", ageGroup: "adult", phoneNumber: "0244888888" },
    ]);

    const res = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ memberIds: [String(one._id)], message: "Only for you" });

    expect(res.status).toBe(201);
    expect(res.body.broadcast.audience).toBe("selected");
    expect(res.body.broadcast.status).toBe("queued");
    expect(res.body.broadcast.deliveredCount).toBe(0);
    expect(res.body.broadcast.providerMessageIds).toEqual(["one-batch"]);

    const smsCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/sms/send"));
    expect(smsCall).toBeDefined();
    const sentBody = JSON.parse(String((smsCall![1] as RequestInit).body));
    expect(sentBody.recipients).toEqual(["+233244777777"]);
    expect(sentBody.recipients).not.toContain("+233244888888");
    expect(String(two._id)).not.toBe(String(one._id));
  });

  it("updates broadcast status from Arkesel delivery reports", async () => {
    env.ARKESEL_API_KEY = "test-arkesel-key";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("balance-details")) {
        return new Response(JSON.stringify({ status: "success", data: { sms_balance: "450" } }), { status: 200 });
      }
      if (url.includes("message-reports")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { msg_ids: string[] };
        const data: Record<string, { status: string }> = {};
        for (const id of body.msg_ids) {
          if (id === "m1") data[id] = { status: "DELIVERED" };
          else if (id === "m2") data[id] = { status: "SUBMITTED" };
          else if (id === "m3") data[id] = { status: "NOT_DELIVERED" };
        }
        return new Response(JSON.stringify({ status: "success", data }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          status: "success",
          data: [
            { id: "m1", recipient: "+233244000001" },
            { id: "m2", recipient: "+233244000002" },
            { id: "m3", recipient: "+233244000003" },
          ],
        }),
        { status: 200 },
      );
    });

    const { token } = await createUser("smsadmin5", "admin");
    await Member.create([
      { firstName: "A", lastName: "One", family: "SHALOM", ageGroup: "adult", phoneNumber: "0244000001" },
      { firstName: "B", lastName: "Two", family: "SHALOM", ageGroup: "adult", phoneNumber: "0244000002" },
      { firstName: "C", lastName: "Three", family: "SHALOM", ageGroup: "adult", phoneNumber: "0244000003" },
    ]);

    const sendRes = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ audience: "all", message: "Delivery check" });
    expect(sendRes.status).toBe(201);
    expect(sendRes.body.broadcast.status).toBe("queued");
    expect(sendRes.body.broadcast.providerMessageIds).toEqual(["m1", "m2", "m3"]);

    const statusRes = await request(app).get("/api/sms/status").set("Authorization", `Bearer ${token}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.history[0].status).toBe("partial");
    expect(statusRes.body.history[0].deliveredCount).toBe(1);
    expect(statusRes.body.history[0].failedCount).toBe(1);
    expect(statusRes.body.history[0].failedNumbers).toEqual(["+233244000003"]);
    expect(statusRes.body.stats.sent).toBe(1);
    expect(statusRes.body.stats.pending).toBe(1);
    expect(statusRes.body.stats.failed).toBe(1);
  });

  it("resends the same message only to the failed numbers", async () => {
    env.ARKESEL_API_KEY = "test-arkesel-key";
    let sendCount = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("balance-details")) {
        return new Response(JSON.stringify({ status: "success", data: { sms_balance: "450" } }), { status: 200 });
      }
      if (url.includes("message-reports")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { msg_ids: string[] };
        const data: Record<string, { status: string }> = {};
        for (const id of body.msg_ids) {
          if (id === "m1") data[id] = { status: "DELIVERED" };
          else if (id === "m2") data[id] = { status: "SUBMITTED" };
          else if (id === "m3") data[id] = { status: "NOT_DELIVERED" };
        }
        return new Response(JSON.stringify({ status: "success", data }), { status: 200 });
      }
      sendCount += 1;
      if (sendCount === 1) {
        return new Response(
          JSON.stringify({
            status: "success",
            data: [
              { id: "m1", recipient: "+233244000001" },
              { id: "m2", recipient: "+233244000002" },
              { id: "m3", recipient: "+233244000003" },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ status: "success", data: [{ id: "r1", recipient: "+233244000003" }] }),
        { status: 200 },
      );
    });

    const { token } = await createUser("smsadmin7", "admin");
    await Member.create([
      { firstName: "A", lastName: "One", family: "JIREH", ageGroup: "adult", phoneNumber: "0244000001" },
      { firstName: "B", lastName: "Two", family: "JIREH", ageGroup: "adult", phoneNumber: "0244000002" },
      { firstName: "C", lastName: "Three", family: "JIREH", ageGroup: "adult", phoneNumber: "0244000003" },
    ]);

    const sendRes = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ audience: "all", message: "Try again later" });
    expect(sendRes.status).toBe(201);

    const statusRes = await request(app).get("/api/sms/status").set("Authorization", `Bearer ${token}`);
    expect(statusRes.body.history[0].status).toBe("partial");
    const originalId = statusRes.body.history[0]._id as string;

    const resendRes = await request(app)
      .post(`/api/sms/${originalId}/resend-failed`)
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(resendRes.status).toBe(201);
    expect(resendRes.body.broadcast.message).toBe("Try again later");
    expect(resendRes.body.broadcast.status).toBe("queued");
    expect(resendRes.body.broadcast.recipientCount).toBe(1);
    expect(resendRes.body.broadcast.providerMessageIds).toEqual(["r1"]);

    const sendCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes("/sms/send"));
    expect(sendCalls).toHaveLength(2);
    const resendBody = JSON.parse(String((sendCalls[1][1] as RequestInit).body));
    expect(resendBody.recipients).toEqual(["+233244000003"]);
    expect(resendBody.message).toBe("Try again later");

    const deliveredOnly = await SmsBroadcast.create({
      senderUserId: sendRes.body.broadcast.senderUserId,
      senderName: "smsadmin7",
      audience: "all",
      message: "Already done",
      recipientCount: 1,
      deliveredCount: 1,
      failedCount: 0,
      segments: 1,
      creditsUsed: 1,
      status: "delivered",
      provider: "arkesel",
      failedNumbers: [],
    });
    const notAllowed = await request(app)
      .post(`/api/sms/${String(deliveredOnly._id)}/resend-failed`)
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(notAllowed.status).toBe(400);
  });

  it("marks a broadcast delivered only when Arkesel says DELIVERED", async () => {
    env.ARKESEL_API_KEY = "test-arkesel-key";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("balance-details")) {
        return new Response(JSON.stringify({ status: "success", data: { sms_balance: "450" } }), { status: 200 });
      }
      if (url.includes("message-reports")) {
        return new Response(
          JSON.stringify({ status: "success", data: { "all-ok": { status: "DELIVERED" } } }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ status: "success", data: [{ id: "all-ok", recipient: "+233244000009" }] }),
        { status: 200 },
      );
    });

    const { token } = await createUser("smsadmin6", "admin");
    await Member.create({
      firstName: "Ok", lastName: "Member", family: "JIREH", ageGroup: "adult", phoneNumber: "0244000009",
    });

    await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ audience: "all", message: "All good" });

    const statusRes = await request(app).get("/api/sms/status").set("Authorization", `Bearer ${token}`);
    expect(statusRes.body.history[0].status).toBe("delivered");
    expect(statusRes.body.history[0].deliveredCount).toBe(1);
    expect(statusRes.body.history[0].failedCount).toBe(0);
    expect(statusRes.body.stats.sent).toBe(1);
    expect(statusRes.body.stats.successRate).toBe(100);
  });

  it("denies a family_head selecting a member outside their family", async () => {
    env.ARKESEL_API_KEY = "test-arkesel-key";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "success", data: [{ id: "fam-batch" }] }), { status: 200 }),
    );

    const { profile: fhProfile, token: fhToken } = await createUser("smsfh2", "family_head");
    await FamilyHead.create({ userId: fhProfile._id, family: "SHALOM" });

    const other = await Member.create({
      firstName: "Rapha",
      lastName: "Member",
      family: "RAPHA",
      ageGroup: "adult",
      phoneNumber: "0244999999",
    });

    const res = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${fhToken}`)
      .send({ memberIds: [String(other._id)], message: "Nope" });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/assigned family/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await SmsBroadcast.countDocuments()).toBe(0);
  });

  it("scopes family_head SMS and email broadcasts strictly to their assigned family", async () => {
    env.ARKESEL_API_KEY = "test-arkesel-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "success", data: [{ id: "fam-batch" }] }), { status: 200 }),
    );

    const { profile: fhProfile, token: fhToken } = await createUser("smsfh", "family_head");
    await FamilyHead.create({ userId: fhProfile._id, family: "SHALOM" });
    const { token: adminToken } = await createUser("smsadmin3", "admin");

    await Member.create([
      { firstName: "Shalom", lastName: "Member", family: "SHALOM", ageGroup: "adult", phoneNumber: "0244555555", email: "s@example.com" },
      { firstName: "Rapha", lastName: "Member", family: "RAPHA", ageGroup: "adult", phoneNumber: "0244666666", email: "r@example.com" },
    ]);

    const allDenied = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${fhToken}`)
      .send({ audience: "all", message: "Nope" });
    expect(allDenied.status).toBe(403);

    const otherFamilyDenied = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${fhToken}`)
      .send({ audience: "RAPHA", message: "Nope" });
    expect(otherFamilyDenied.status).toBe(403);

    const ownOk = await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${fhToken}`)
      .send({ audience: "SHALOM", message: "Shalom meeting" });
    expect(ownOk.status).toBe(201);
    expect(ownOk.body.broadcast.status).toBe("queued");
    expect(ownOk.body.broadcast.deliveredCount).toBe(0);

    await request(app)
      .post("/api/sms/send")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ audience: "RAPHA", message: "Rapha meeting" });

    const fhHistory = await request(app).get("/api/sms/status").set("Authorization", `Bearer ${fhToken}`);
    expect(fhHistory.status).toBe(200);
    expect(fhHistory.body.history).toHaveLength(1);
    expect(fhHistory.body.history[0].audience).toBe("SHALOM");

    const emailOtherDenied = await request(app)
      .post("/api/email/broadcast")
      .set("Authorization", `Bearer ${fhToken}`)
      .send({ audience: "RAPHA", subject: "Hi", message: "Test" });
    expect(emailOtherDenied.status).toBe(403);

    const emailNoSmtp = await request(app)
      .post("/api/email/broadcast")
      .set("Authorization", `Bearer ${fhToken}`)
      .send({ audience: "SHALOM", subject: "Hi", message: "Test" });
    expect(emailNoSmtp.status).toBe(503);
    expect(emailNoSmtp.body.error).toMatch(/SMTP/i);
  });
});
