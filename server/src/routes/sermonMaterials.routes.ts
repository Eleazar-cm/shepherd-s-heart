import { Router } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PreachingSchedule } from "../models/PreachingSchedule.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireOwnGuestSlot } from "../middleware/requireOwnGuestSlot.js";
import { signSermonMaterialPath, verifySermonMaterialSignature } from "../services/signedUrl.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERMON_MATERIALS_DIR = path.resolve(__dirname, "../../uploads/sermon-materials");
fs.mkdirSync(SERMON_MATERIALS_DIR, { recursive: true });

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

const sermonMaterialUpload = multer({
  storage: multer.diskStorage({
    destination: SERMON_MATERIALS_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || "";
      cb(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_SIZE },
  fileFilter: documentFileFilter,
});

export const sermonMaterialsRouter = Router();

sermonMaterialsRouter.post(
  "/:scheduleId",
  requireAuth,
  requireOwnGuestSlot(),
  sermonMaterialUpload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const entry = req.scheduleEntry!;
    const expiresInSeconds = Math.max(
      (new Date(entry.serviceDate).getTime() + ONE_DAY_SECONDS * 1000 - Date.now()) / 1000,
      ONE_DAY_SECONDS,
    );
    const url = signSermonMaterialPath(req.file.filename, expiresInSeconds);
    await PreachingSchedule.findByIdAndUpdate(entry._id, { materialUrl: url });
    res.status(201).json({ url });
  }),
);

sermonMaterialsRouter.get("/:filename", (req, res) => {
  const { filename } = req.params;
  const { exp, sig } = req.query as { exp?: string; sig?: string };
  if (!verifySermonMaterialSignature(filename, exp, sig)) {
    return res.status(403).json({ error: "Invalid or expired signature" });
  }
  const filePath = path.join(SERMON_MATERIALS_DIR, filename);
  if (path.dirname(filePath) !== SERMON_MATERIALS_DIR) {
    return res.status(400).json({ error: "Invalid filename" });
  }
  res.sendFile(filePath, (err) => {
    if (err) res.status(404).json({ error: "Not found" });
  });
});
