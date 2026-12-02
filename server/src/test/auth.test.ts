import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";

const app = createApp();

async function seedAdmin() {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({
    username: "admin",
    pinHash,
    pinPlaintext: "1234",
    displayName: "Admin",
  });
  await UserRole.create({ userId: profile._id, role: "admin" });
  return profile;
}

describe("auth", () => {
  beforeEach(async () => {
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
});

describe("members", () => {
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
      pinPlaintext: "5678",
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
