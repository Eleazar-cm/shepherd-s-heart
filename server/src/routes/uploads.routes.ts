import { Router } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { isStaffOrAdmin, isPastorOrAdmin } from "../services/roles.service.js";
import { signMemberPhotoPath, verifyMemberPhotoSignature } from "../services/signedUrl.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_ROOT = path.resolve(__dirname, "../../uploads");
const MEMBER_PHOTOS_DIR = path.join(UPLOADS_ROOT, "member-photos");
export const THEME_IMAGES_DIR = path.join(UPLOADS_ROOT, "theme-images");

for (const dir of [MEMBER_PHOTOS_DIR, THEME_IMAGES_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const imageFileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  if (!file.mimetype.startsWith("image/")) {
    cb(new Error("Only image files are allowed"));
    return;
  }
  cb(null, true);
};

const MAX_SIZE = 5 * 1024 * 1024;

const memberPhotoUpload = multer({
  storage: multer.diskStorage({
    destination: MEMBER_PHOTOS_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || ".jpg";
      cb(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_SIZE },
  fileFilter: imageFileFilter,
});

const themeImageUpload = multer({
  storage: multer.diskStorage({
    destination: THEME_IMAGES_DIR,
    filename: (req, file, cb) => {
      const year = (req.body?.year ?? "unknown").toString().replace(/[^a-z0-9]/gi, "");
      const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
      cb(null, `${year}-${Date.now()}-${safeName}`);
    },
  }),
  limits: { fileSize: MAX_SIZE },
  fileFilter: imageFileFilter,
});

export const uploadsRouter = Router();

uploadsRouter.post(
  "/member-photo",
  requireAuth,
  requireCheck(isStaffOrAdmin),
  memberPhotoUpload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const url = signMemberPhotoPath(req.file.filename);
    res.status(201).json({ url });
  }),
);

uploadsRouter.post(
  "/theme-image",
  requireAuth,
  requireCheck(isPastorOrAdmin),
  themeImageUpload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    res.status(201).json({ url: `/uploads/theme-images/${req.file.filename}` });
  }),
);

uploadsRouter.get("/member-photos/:filename", (req, res) => {
  const { filename } = req.params;
  const { exp, sig } = req.query as { exp?: string; sig?: string };
  if (!verifyMemberPhotoSignature(filename, exp, sig)) {
    return res.status(403).json({ error: "Invalid or expired signature" });
  }
  const filePath = path.join(MEMBER_PHOTOS_DIR, filename);
  if (path.dirname(filePath) !== MEMBER_PHOTOS_DIR) {
    return res.status(400).json({ error: "Invalid filename" });
  }
  res.sendFile(filePath, (err) => {
    if (err) res.status(404).json({ error: "Not found" });
  });
});
