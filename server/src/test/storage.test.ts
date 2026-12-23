import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole, type Role } from "../models/UserRole.js";
import { MediaDocument } from "../models/MediaDocument.js";
import { PreachingSchedule } from "../models/PreachingSchedule.js";
import { UploadedImage } from "../models/UploadedImage.js";

const app = createApp();

async function createUser(username: string, role?: Role) {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({ username, pinHash, displayName: username });
  if (role) await UserRole.create({ userId: profile._id, role });
  const login = await request(app).post("/api/auth/login").send({ username, pin: "1234" });
  return { profile, token: login.body.token as string };
}

const PDF_BYTES = Buffer.from("%PDF-1.4 test content for storage");
const PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000100e221bc330000000049454e44ae426082",
  "hex",
);

// Keep the response body as raw bytes instead of letting superagent parse it.
function binaryParser(res: unknown, callback: (err: Error | null, body: unknown) => void) {
  const stream = res as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  stream.on("end", () => callback(null, Buffer.concat(chunks)));
}

describe("media library files stored in MongoDB", () => {
  it("stores an uploaded PDF in MongoDB, serves it by signed URL, and removes it on delete", async () => {
    const { token } = await createUser("medialibadmin", "admin");

    const upload = await request(app)
      .post("/api/media-documents")
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Weekly Bulletin")
      .field("category", "Newsletters")
      .field("type", "document")
      .attach("file", PDF_BYTES, { filename: "bulletin.pdf", contentType: "application/pdf" });

    expect(upload.status).toBe(201);
    const fileUrl = upload.body.document.fileUrl as string;
    expect(fileUrl).toMatch(/^\/api\/media-documents\/file\/.+\.pdf\?exp=\d+&sig=[a-f0-9]+$/);

    const filename = fileUrl.split("/").pop()!.split("?")[0];
    const stored = await UploadedImage.findOne({ kind: "media-document", filename });
    expect(stored).not.toBeNull();
    expect(stored!.contentType).toBe("application/pdf");
    expect(Buffer.compare(stored!.data, PDF_BYTES)).toBe(0);

    const served = await request(app).get(fileUrl).buffer(true).parse(binaryParser);
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toContain("application/pdf");
    expect(Buffer.compare(served.body as unknown as Buffer, PDF_BYTES)).toBe(0);

    const badSig = await request(app).get(`${fileUrl.split("?")[0]}?exp=${new URLSearchParams(fileUrl.split("?")[1]).get("exp")}&sig=${"0".repeat(64)}`);
    expect(badSig.status).toBe(403);

    const deleted = await request(app).delete(`/api/media-documents/${upload.body.document._id}`).set("Authorization", `Bearer ${token}`);
    expect(deleted.status).toBe(200);
    expect(await UploadedImage.countDocuments({ kind: "media-document", filename })).toBe(0);
    expect(await MediaDocument.countDocuments()).toBe(0);

    const afterDelete = await request(app).get(fileUrl);
    expect(afterDelete.status).toBe(404);
  });

  it("accepts images and rejects files of a disallowed type", async () => {
    const { token } = await createUser("medialibadmin2", "admin");

    const image = await request(app)
      .post("/api/media-documents")
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Event Poster")
      .field("category", "Other")
      .field("type", "image")
      .attach("file", PNG_BYTES, { filename: "poster.png", contentType: "image/png" });
    expect(image.status).toBe(201);

    const served = await request(app).get(image.body.document.fileUrl).buffer(true).parse(binaryParser);
    expect(served.status).toBe(200);
    expect(Buffer.compare(served.body as unknown as Buffer, PNG_BYTES)).toBe(0);

    const badType = await request(app)
      .post("/api/media-documents")
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Script")
      .field("category", "Other")
      .field("type", "document")
      .attach("file", Buffer.from("echo hi"), { filename: "script.sh", contentType: "application/x-sh" });
    expect(badType.status).toBeGreaterThanOrEqual(400);
    expect(await UploadedImage.countDocuments({ kind: "media-document" })).toBe(1);
  });
});

describe("sermon material files stored in MongoDB", () => {
  it("stores a guest preacher upload in MongoDB and serves it by signed URL", async () => {
    const { profile, token } = await createUser("storagepreacher", "guest_preacher");
    const schedule = await PreachingSchedule.create({
      serviceDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      topic: "Stored Sermon",
      preacherName: "Guest One",
      preacherUserId: profile._id,
      isGuest: true,
    });

    const upload = await request(app)
      .post(`/api/sermon-materials/${schedule._id}`)
      .set("Authorization", `Bearer ${token}`)
      .attach("file", PDF_BYTES, { filename: "sermon.pdf", contentType: "application/pdf" });

    expect(upload.status).toBe(201);
    const url = upload.body.url as string;
    expect(url).toMatch(/^\/api\/sermon-materials\/.+\.pdf\?exp=[\d.]+&sig=[a-f0-9]+$/);

    const filename = url.split("/").pop()!.split("?")[0];
    const stored = await UploadedImage.findOne({ kind: "sermon-material", filename });
    expect(stored).not.toBeNull();
    expect(Buffer.compare(stored!.data, PDF_BYTES)).toBe(0);

    const served = await request(app).get(url).buffer(true).parse(binaryParser);
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toContain("application/pdf");
    expect(Buffer.compare(served.body as unknown as Buffer, PDF_BYTES)).toBe(0);

    const noSig = await request(app).get(url.split("?")[0]);
    expect(noSig.status).toBe(403);

    const params = new URLSearchParams(url.split("?")[1]);
    const expired = await request(app).get(`${url.split("?")[0]}?exp=1&sig=${params.get("sig")}`);
    expect(expired.status).toBe(403);

    const missing = await request(app).get(`/api/sermon-materials/no-such-file.pdf?exp=${new URLSearchParams(url.split("?")[1]).get("exp")}&sig=${new URLSearchParams(url.split("?")[1]).get("sig")}`);
    expect(missing.status).toBe(403);

    const updated = await PreachingSchedule.findById(schedule._id);
    expect(updated?.materialUrl).toBe(url);
  });

  it("rejects files over the 15 MB limit and disallowed types", async () => {
    const { profile, token } = await createUser("storagepreacher2", "guest_preacher");
    const schedule = await PreachingSchedule.create({
      serviceDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      topic: "Size Limit Sermon",
      preacherName: "Guest Two",
      preacherUserId: profile._id,
      isGuest: true,
    });

    const badType = await request(app)
      .post(`/api/sermon-materials/${schedule._id}`)
      .set("Authorization", `Bearer ${token}`)
      .attach("file", Buffer.from("echo hi"), { filename: "script.sh", contentType: "application/x-sh" });
    expect(badType.status).toBeGreaterThanOrEqual(400);
    expect(await UploadedImage.countDocuments({ kind: "sermon-material" })).toBe(0);

    const tooBig = Buffer.alloc(15 * 1024 * 1024 + 1, 1);
    const big = await request(app)
      .post(`/api/sermon-materials/${schedule._id}`)
      .set("Authorization", `Bearer ${token}`)
      .attach("file", tooBig, { filename: "big.pdf", contentType: "application/pdf" });
    expect(big.status).toBeGreaterThanOrEqual(400);
    expect(await UploadedImage.countDocuments({ kind: "sermon-material" })).toBe(0);
  });
});
