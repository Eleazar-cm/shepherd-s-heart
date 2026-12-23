import { describe, it, expect } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { Profile } from "../models/Profile.js";
import { UserRole, type Role } from "../models/UserRole.js";
import { UploadedImage } from "../models/UploadedImage.js";
import { signMemberPhotoPath } from "../services/signedUrl.service.js";

const app = createApp();

async function createUser(username: string, role?: Role) {
  const pinHash = await bcrypt.hash("1234", 10);
  const profile = await Profile.create({ username, pinHash, displayName: username });
  if (role) await UserRole.create({ userId: profile._id, role });
  const login = await request(app).post("/api/auth/login").send({ username, pin: "1234" });
  return login.body.token as string;
}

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

describe("uploads stored in MongoDB", () => {
  it("stores a member photo in MongoDB, returns a signed URL, and serves it", async () => {
    const token = await createUser("photostaff", "staff");

    const upload = await request(app)
      .post("/api/uploads/member-photo")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", PNG_BYTES, { filename: "member.png", contentType: "image/png" });

    expect(upload.status).toBe(201);
    expect(upload.body.url).toMatch(/^\/api\/uploads\/member-photos\/.+\.png\?exp=\d+&sig=[a-f0-9]+$/);

    const filename = upload.body.url.split("/").pop()!.split("?")[0];
    const stored = await UploadedImage.findOne({ kind: "member-photo", filename });
    expect(stored).not.toBeNull();
    expect(stored!.contentType).toBe("image/png");
    expect(Buffer.compare(stored!.data, PNG_BYTES)).toBe(0);

    const served = await request(app).get(upload.body.url).buffer(true).parse(binaryParser);
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toContain("image/png");
    expect(Buffer.compare(served.body as unknown as Buffer, PNG_BYTES)).toBe(0);
  });

  it("returns 404 for a validly signed path that does not exist", async () => {
    const url = signMemberPhotoPath("missing-file.png");
    const res = await request(app).get(url);
    expect(res.status).toBe(404);
  });

  it("rejects member photo access with a bad or missing signature", async () => {
    const token = await createUser("sigstaff", "staff");
    const upload = await request(app)
      .post("/api/uploads/member-photo")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", PNG_BYTES, { filename: "sig.png", contentType: "image/png" });
    expect(upload.status).toBe(201);

    const [pathOnly, query] = upload.body.url.split("?");
    const params = new URLSearchParams(query);

    const noSig = await request(app).get(pathOnly);
    expect(noSig.status).toBe(403);

    const wrongSig = await request(app).get(`${pathOnly}?exp=${params.get("exp")}&sig=${"0".repeat(64)}`);
    expect(wrongSig.status).toBe(403);

    const expired = await request(app).get(`${pathOnly}?exp=1&sig=${params.get("sig")}`);
    expect(expired.status).toBe(403);

    const tampered = await request(app).get(
      `/api/uploads/member-photos/other.png?exp=${params.get("exp")}&sig=${params.get("sig")}`,
    );
    expect(tampered.status).toBe(403);
  });

  it("rejects non-image uploads and files over 5 MB", async () => {
    const token = await createUser("limitstaff", "staff");

    const text = await request(app)
      .post("/api/uploads/member-photo")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", Buffer.from("hello"), { filename: "notes.txt", contentType: "text/plain" });
    expect(text.status).toBeGreaterThanOrEqual(400);
    expect(await UploadedImage.countDocuments()).toBe(0);

    const tooBig = Buffer.alloc(5 * 1024 * 1024 + 1, 1);
    const big = await request(app)
      .post("/api/uploads/member-photo")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", tooBig, { filename: "big.png", contentType: "image/png" });
    expect(big.status).toBeGreaterThanOrEqual(400);
    expect(await UploadedImage.countDocuments()).toBe(0);
  });

  it("stores and serves theme images by the same URL the front end expects", async () => {
    const token = await createUser("themepastor", "pastor");

    const upload = await request(app)
      .post("/api/uploads/theme-image")
      .set("Authorization", `Bearer ${token}`)
      .field("year", "2026")
      .attach("file", PNG_BYTES, { filename: "theme image.png", contentType: "image/png" });

    expect(upload.status).toBe(201);
    expect(upload.body.url).toMatch(/^\/uploads\/theme-images\/2026-\d+-theme_image\.png$/);

    const filename = upload.body.url.split("/").pop()!;
    const stored = await UploadedImage.findOne({ kind: "theme-image", filename });
    expect(stored).not.toBeNull();
    expect(Buffer.compare(stored!.data, PNG_BYTES)).toBe(0);

    const served = await request(app).get(upload.body.url).buffer(true).parse(binaryParser);
    expect(served.status).toBe(200);
    expect(served.headers["content-type"]).toContain("image/png");
    expect(Buffer.compare(served.body as unknown as Buffer, PNG_BYTES)).toBe(0);

    const missing = await request(app).get("/uploads/theme-images/does-not-exist.png");
    expect(missing.status).toBe(404);
  });

  it("prevents members from uploading photos or theme images", async () => {
    const token = await createUser("plainuploader");

    const photo = await request(app)
      .post("/api/uploads/member-photo")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", PNG_BYTES, { filename: "member.png", contentType: "image/png" });
    expect(photo.status).toBe(403);

    const theme = await request(app)
      .post("/api/uploads/theme-image")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", PNG_BYTES, { filename: "theme.png", contentType: "image/png" });
    expect(theme.status).toBe(403);
    expect(await UploadedImage.countDocuments()).toBe(0);
  });
});
