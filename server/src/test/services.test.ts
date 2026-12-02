import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";

const app = createApp();

async function createAdmin(username: string) {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({ username, pinHash, pinPlaintext: "1234", displayName: username });
  await UserRole.create({ userId: profile._id, role: "admin" });
  const login = await request(app).post("/api/auth/login").send({ username, pin: "1234" });
  return login.body.token as string;
}

describe("service schedules", () => {
  it("creates a recurring service and reuses the same event for the same date", async () => {
    const token = await createAdmin("serviceadmin");

    const created = await request(app)
      .post("/api/services")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Sunday Morning Service", dayOfWeek: 0, time: "08:00" });
    expect(created.status).toBe(201);
    const serviceId = created.body.service._id;

    const list = await request(app).get("/api/services").set("Authorization", `Bearer ${token}`);
    expect(list.body.services).toHaveLength(1);

    const session1 = await request(app)
      .post(`/api/services/${serviceId}/session`)
      .set("Authorization", `Bearer ${token}`)
      .send({ date: "2026-07-05" });
    expect(session1.status).toBe(200);
    expect(session1.body.event.title).toBe("Sunday Morning Service");

    const session2 = await request(app)
      .post(`/api/services/${serviceId}/session`)
      .set("Authorization", `Bearer ${token}`)
      .send({ date: "2026-07-05" });
    expect(session2.body.event._id).toBe(session1.body.event._id);

    const session3 = await request(app)
      .post(`/api/services/${serviceId}/session`)
      .set("Authorization", `Bearer ${token}`)
      .send({ date: "2026-07-12" });
    expect(session3.body.event._id).not.toBe(session1.body.event._id);
  });

  it("rejects non-admin writes", async () => {
    const pinHash = await bcrypt.hash("1234", 10);
    await Profile.create({ username: "plainservice", pinHash, pinPlaintext: "1234", displayName: "x" });
    const login = await request(app).post("/api/auth/login").send({ username: "plainservice", pin: "1234" });

    const res = await request(app)
      .post("/api/services")
      .set("Authorization", `Bearer ${login.body.token}`)
      .send({ name: "Nope", dayOfWeek: 0, time: "08:00" });
    expect(res.status).toBe(403);
  });
});
