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
    expect(sendRes.body.broadcast.status).toBe("sent");
    expect(sendRes.body.broadcast.deliveredCount).toBe(2);
    expect(sendRes.body.broadcast.providerBatchId).toBe("batch-123");
    expect(sendRes.body.balance).toBe(450);

    const smsCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/sms/send"));
    expect(smsCall).toBeDefined();
    const sentBody = JSON.parse(String((smsCall![1] as RequestInit).body));
    expect(sentBody.recipients).toEqual(["+233244111111", "+233502222222"]);

    const statusRes = await request(app).get("/api/sms/status").set("Authorization", `Bearer ${token}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.configured).toBe(true);
    expect(statusRes.body.history).toHaveLength(1);
    expect(statusRes.body.stats.sent).toBe(2);
    expect(statusRes.body.stats.successRate).toBe(100);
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
    expect(res.body.broadcast.deliveredCount).toBe(1);

    const smsCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/sms/send"));
    expect(smsCall).toBeDefined();
    const sentBody = JSON.parse(String((smsCall![1] as RequestInit).body));
    expect(sentBody.recipients).toEqual(["+233244777777"]);
    expect(sentBody.recipients).not.toContain("+233244888888");
    expect(String(two._id)).not.toBe(String(one._id));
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
    expect(ownOk.body.broadcast.deliveredCount).toBe(1);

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
