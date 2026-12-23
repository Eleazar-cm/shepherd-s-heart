import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";
import { resetLoginRateLimit } from "../routes/auth.routes.js";

const app = createApp();

async function seedAdmin() {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({
    username: "admin",
    pinHash,
    displayName: "Admin",
  });
  await UserRole.create({ userId: profile._id, role: "admin" });
  return profile;
}

describe("auth", () => {
  beforeEach(async () => {
    resetLoginRateLimit();
    await seedAdmin();
  });

  it("logs in with correct username/pin and returns a token with sorted roles", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "admin", pin: "1234" });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf("string");
    expect(res.body.user.roles).toEqual(["admin"]);
  });

  it("rejects a wrong pin", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "admin", pin: "9999" });
    expect(res.status).toBe(401);
  });

  it("rejects an unknown username", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "nobody", pin: "1234" });
    expect(res.status).toBe(401);
  });

  it("rejects a malformed pin before hitting the database", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "admin", pin: "12" });
    expect(res.status).toBe(400);
  });

  it("blocks a username for 15 minutes after 5 wrong PINs", async () => {
    for (let i = 0; i < 5; i++) {
      const wrong = await request(app).post("/api/auth/login").send({ username: "admin", pin: "9999" });
      expect(wrong.status).toBe(401);
    }
    const blocked = await request(app).post("/api/auth/login").send({ username: "admin", pin: "1234" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe("Too many wrong tries. Try again in 15 minutes.");
  });

  it("blocks an unknown username the same way without revealing it does not exist", async () => {
    for (let i = 0; i < 5; i++) {
      await request(app).post("/api/auth/login").send({ username: "nobody", pin: "9999" });
    }
    const blocked = await request(app).post("/api/auth/login").send({ username: "nobody", pin: "1234" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe("Too many wrong tries. Try again in 15 minutes.");
  });

  it("resets the failed-try counter after a successful login", async () => {
    for (let i = 0; i < 4; i++) {
      const wrong = await request(app).post("/api/auth/login").send({ username: "admin", pin: "9999" });
      expect(wrong.status).toBe(401);
    }
    const ok = await request(app).post("/api/auth/login").send({ username: "admin", pin: "1234" });
    expect(ok.status).toBe(200);
    for (let i = 0; i < 4; i++) {
      const wrong = await request(app).post("/api/auth/login").send({ username: "admin", pin: "9999" });
      expect(wrong.status).toBe(401);
    }
    const stillOk = await request(app).post("/api/auth/login").send({ username: "admin", pin: "1234" });
    expect(stillOk.status).toBe(200);
  });
});

describe("PIN storage and admin users", () => {
  beforeEach(async () => {
    resetLoginRateLimit();
    await seedAdmin();
  });

  async function loginAdmin() {
    const login = await request(app).post("/api/auth/login").send({ username: "admin", pin: "1234" });
    return login.body.token as string;
  }

  it("does not store the plain PIN on create or reset", async () => {
    const token = await loginAdmin();

    const create = await request(app)
      .post("/api/admin/users")
      .set("Authorization", `Bearer ${token}`)
      .send({ username: "newstaff", pin: "5555", role: "staff" });
    expect(create.status).toBe(201);

    const createdRaw = await Profile.collection.findOne({ username: "newstaff" });
    expect(createdRaw).not.toBeNull();
    expect(createdRaw).not.toHaveProperty("pinPlaintext");
    expect(typeof createdRaw?.pinHash).toBe("string");
    expect(createdRaw?.pinHash).not.toBe("5555");

    const reset = await request(app)
      .post(`/api/admin/users/${create.body.userId}/reset-pin`)
      .set("Authorization", `Bearer ${token}`)
      .send({ pin: "7777" });
    expect(reset.status).toBe(200);

    const resetRaw = await Profile.collection.findOne({ username: "newstaff" });
    expect(resetRaw).not.toHaveProperty("pinPlaintext");

    const login = await request(app).post("/api/auth/login").send({ username: "newstaff", pin: "7777" });
    expect(login.status).toBe(200);
  });

  it("has removed the pins endpoint", async () => {
    const token = await loginAdmin();
    const res = await request(app).get("/api/admin/users/pins").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });
});

describe("members", () => {
  beforeEach(() => {
    resetLoginRateLimit();
  });

  it("401s without a token", async () => {
    const res = await request(app).get("/api/members");
    expect(res.status).toBe(401);
  });

  it("200s with a valid token and returns an empty list", async () => {
    await seedAdmin();
    const login = await request(app).post("/api/auth/login").send({ username: "admin", pin: "1234" });
    const token = login.body.token;

    const res = await request(app).get("/api/members").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.members).toEqual([]);
  });

  it("lets an admin create a member and a member-role token cannot", async () => {
    await seedAdmin();
    const login = await request(app).post("/api/auth/login").send({ username: "admin", pin: "1234" });
    const token = login.body.token;

    const create = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${token}`)
      .send({ firstName: "Jane", lastName: "Doe", family: "SHALOM", ageGroup: "adult" });
    expect(create.status).toBe(201);
    expect(create.body.member.firstName).toBe("Jane");

    const plainPinHash = await bcrypt.hash("5678", 10);
    await Profile.create({
      username: "plainmember",
      pinHash: plainPinHash,
      displayName: "Plain Member",
    });
    const memberLogin = await request(app).post("/api/auth/login").send({ username: "plainmember", pin: "5678" });
    const memberToken = memberLogin.body.token;

    const forbidden = await request(app)
      .post("/api/members")
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ firstName: "Nope", lastName: "Nope", family: "SHALOM" });
    expect(forbidden.status).toBe(403);
  });
});
