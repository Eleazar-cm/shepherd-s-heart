import { Router, type Request, type Response } from "express";
import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { isStaffOrAdmin, isPastorOrAdmin } from "../services/roles.service.js";
import { signMemberPhotoPath, verifyMemberPhotoSignature } from "../services/signedUrl.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { UploadedImage, type UploadKind } from "../models/UploadedImage.js";

const imageFileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  if (!file.mimetype.startsWith("image/")) {
    cb(new Error("Only image files are allowed"));
    return;
  }
  cb(null, true);
};

const MAX_SIZE = 5 * 1024 * 1024;

// Files are held in memory and written to MongoDB, so uploads survive restarts
// and deploys on hosts without a persistent disk.
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE },
  fileFilter: imageFileFilter,
});

const SAFE_FILENAME = /^[A-Za-z0-9._-]+$/;

function isSafeFilename(filename: string): boolean {
  return SAFE_FILENAME.test(filename) && !filename.includes("..");
}

async function storeImage(kind: UploadKind, filename: string, file: Express.Multer.File) {
  await UploadedImage.findOneAndUpdate(
    { kind, filename },
    { $set: { kind, filename, contentType: file.mimetype, size: file.size, data: file.buffer } },
    { upsert: true },
  );
}

async function sendStoredImage(res: Response, kind: UploadKind, filename: string) {
  if (!isSafeFilename(filename)) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }
  const image = await UploadedImage.findOne({ kind, filename });
  if (!image) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.set("Content-Type", image.contentType);
  res.set("Cache-Control", kind === "member-photo" ? "private, max-age=3600" : "public, max-age=31536000, immutable");
  res.send(Buffer.from(image.data));
}

export const uploadsRouter = Router();

uploadsRouter.post(
  "/member-photo",
  requireAuth,
  requireCheck(isStaffOrAdmin),
  imageUpload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const ext = path.extname(req.file.originalname).replace(/[^A-Za-z0-9.]/g, "") || ".jpg";
    const filename = `${randomUUID()}${ext}`;
    await storeImage("member-photo", filename, req.file);
    const url = signMemberPhotoPath(filename);
    res.status(201).json({ url });
  }),
);

uploadsRouter.post(
  "/theme-image",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  imageUpload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const year = (req.body?.year ?? "unknown").toString().replace(/[^a-z0-9]/gi, "");
    const safeName = path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
    const filename = `${year}-${Date.now()}-${safeName}`;
    await storeImage("theme-image", filename, req.file);
    res.status(201).json({ url: `/uploads/theme-images/${filename}` });
  }),
);

uploadsRouter.get(
  "/member-photos/:filename",
  asyncHandler(async (req, res) => {
    const { filename } = req.params;
    const { exp, sig } = req.query as { exp?: string; sig?: string };
    if (!verifyMemberPhotoSignature(filename, exp, sig)) {
      return res.status(403).json({ error: "Invalid or expired signature" });
    }
    await sendStoredImage(res, "member-photo", filename);
  }),
);

export const serveThemeImage = asyncHandler(async (req: Request, res: Response) => {
  await sendStoredImage(res, "theme-image", req.params.filename);
});
