import { Router } from "express";
import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PreachingSchedule } from "../models/PreachingSchedule.js";
import { UploadedImage } from "../models/UploadedImage.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireOwnGuestSlot } from "../middleware/requireOwnGuestSlot.js";
import { signSermonMaterialPath, verifySermonMaterialSignature } from "../services/signedUrl.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

const documentFileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  if (!file.mimetype.startsWith("image/") && !ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(new Error("Only PDF, Word, PowerPoint, or image files are allowed"));
    return;
  }
  cb(null, true);
};

const MAX_SIZE = 15 * 1024 * 1024;
const ONE_DAY_SECONDS = 60 * 60 * 24;

// Files are held in memory and written to MongoDB, so uploads survive restarts
// and deploys on hosts without a persistent disk.
const sermonMaterialUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE },
  fileFilter: documentFileFilter,
});

const SAFE_FILENAME = /^[A-Za-z0-9._-]+$/;

function isSafeFilename(filename: string): boolean {
  return SAFE_FILENAME.test(filename) && !filename.includes("..");
}

export const sermonMaterialsRouter = Router();

sermonMaterialsRouter.post(
  "/:scheduleId",
  requireAuth,
  requireOwnGuestSlot(),
  sermonMaterialUpload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const entry = req.scheduleEntry!;
    const ext = path.extname(req.file.originalname).replace(/[^A-Za-z0-9.]/g, "") || "";
    const filename = `${randomUUID()}${ext}`;
    await UploadedImage.findOneAndUpdate(
      { kind: "sermon-material", filename },
      {
        $set: {
          kind: "sermon-material",
          filename,
          contentType: req.file.mimetype,
          size: req.file.size,
          data: req.file.buffer,
        },
      },
      { upsert: true },
    );
    const expiresInSeconds = Math.max(
      (new Date(entry.serviceDate).getTime() + ONE_DAY_SECONDS * 1000 - Date.now()) / 1000,
      ONE_DAY_SECONDS,
    );
    const url = signSermonMaterialPath(filename, expiresInSeconds);
    await PreachingSchedule.findByIdAndUpdate(entry._id, { materialUrl: url });
    res.status(201).json({ url });
  }),
);

sermonMaterialsRouter.get(
  "/:filename",
  asyncHandler(async (req, res) => {
    const { filename } = req.params;
    const { exp, sig } = req.query as { exp?: string; sig?: string };
    if (!verifySermonMaterialSignature(filename, exp, sig)) {
      return res.status(403).json({ error: "Invalid or expired signature" });
    }
    if (!isSafeFilename(filename)) {
      return res.status(400).json({ error: "Invalid filename" });
    }
    const file = await UploadedImage.findOne({ kind: "sermon-material", filename });
    if (!file) return res.status(404).json({ error: "Not found" });
    res.set("Content-Type", file.contentType);
    res.set("Cache-Control", "private, max-age=3600");
    res.send(Buffer.from(file.data));
  }),
);
