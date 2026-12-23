import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MediaDocument, MEDIA_CATEGORIES, MEDIA_TYPES } from "../models/MediaDocument.js";
import { UploadedImage } from "../models/UploadedImage.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { attachScope } from "../middleware/attachScope.js";
import { canManageMembership, isMediaPublicity } from "../services/roles.service.js";
import { signMediaDocumentPath, verifyMediaDocumentSignature } from "../services/signedUrl.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

// The Media & Publicity team gets the same read/write access to this library as staff —
// either via the dedicated media_publicity role, or (legacy path) an aux_secretary whose
// auxiliary assignment is media_publicity — without opening it to every other role.
function isMediaSecretary(req: Request): boolean {
  if (isMediaPublicity(req.user!.roles)) return true;
  return req.scope?.kind === "auxiliary" && req.scope.auxiliary === "media_publicity";
}

function requireMediaAccess(req: Request, res: Response, next: NextFunction) {
  if (canManageMembership(req.user!.roles) || isMediaSecretary(req)) return next();
  return res.status(403).json({ error: "Forbidden" });
}

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/ogg",
]);

const mediaFileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  if (!file.mimetype.startsWith("image/") && !ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(new Error("Only PDF, Word, PowerPoint, audio, or image files are allowed"));
    return;
  }
  cb(null, true);
};

const MAX_SIZE = 25 * 1024 * 1024;

// Files are held in memory and written to MongoDB, so uploads survive restarts
// and deploys on hosts without a persistent disk.
const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE },
  fileFilter: mediaFileFilter,
});

const SAFE_FILENAME = /^[A-Za-z0-9._-]+$/;

function isSafeFilename(filename: string): boolean {
  return SAFE_FILENAME.test(filename) && !filename.includes("..");
}

export const mediaDocumentsRouter = Router();

const createSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  category: z.enum(MEDIA_CATEGORIES),
  type: z.enum(MEDIA_TYPES),
  externalUrl: z.string().trim().url().optional().or(z.literal("")),
});

mediaDocumentsRouter.get(
  "/",
  requireAuth,
  attachScope,
  requireMediaAccess,
  asyncHandler(async (_req, res) => {
    const documents = await MediaDocument.find().sort({ createdAt: -1 });
    res.json({ documents });
  }),
);

mediaDocumentsRouter.post(
  "/",
  requireAuth,
  attachScope,
  requireMediaAccess,
  mediaUpload.single("file"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const { title, description, category, type, externalUrl } = parsed.data;

    let fileUrl: string | null = null;
    if (type === "video") {
      if (!externalUrl) return res.status(400).json({ error: "A video link is required" });
    } else {
      if (!req.file) return res.status(400).json({ error: "A file is required" });
      const ext = path.extname(req.file.originalname).replace(/[^A-Za-z0-9.]/g, "") || "";
      const filename = `${randomUUID()}${ext}`;
      await UploadedImage.findOneAndUpdate(
        { kind: "media-document", filename },
        {
          $set: {
            kind: "media-document",
            filename,
            contentType: req.file.mimetype,
            size: req.file.size,
            data: req.file.buffer,
          },
        },
        { upsert: true },
      );
      fileUrl = signMediaDocumentPath(filename);
    }

    const doc = await MediaDocument.create({
      title,
      description: description || null,
      category,
      type,
      fileUrl,
      externalUrl: type === "video" ? externalUrl : null,
      uploadedBy: req.user!.id,
    });
    res.status(201).json({ document: doc });
  }),
);

mediaDocumentsRouter.delete(
  "/:id",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const doc = await MediaDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "Document not found" });

    const isFullEditor = canManageMembership(req.user!.roles);
    const isOwnUpload = isMediaSecretary(req) && doc.uploadedBy?.toString() === req.user!.id;
    if (!isFullEditor && !isOwnUpload) return res.status(403).json({ error: "Forbidden" });

    await doc.deleteOne();
    if (doc.fileUrl) {
      const filename = doc.fileUrl.split("/").pop()?.split("?")[0];
      if (filename && isSafeFilename(filename)) {
        await UploadedImage.deleteOne({ kind: "media-document", filename });
      }
    }
    res.json({ ok: true });
  }),
);

mediaDocumentsRouter.get(
  "/file/:filename",
  asyncHandler(async (req, res) => {
    const { filename } = req.params;
    const { exp, sig } = req.query as { exp?: string; sig?: string };
    if (!verifyMediaDocumentSignature(filename, exp, sig)) {
      return res.status(403).json({ error: "Invalid or expired signature" });
    }
    if (!isSafeFilename(filename)) {
      return res.status(400).json({ error: "Invalid filename" });
    }
    const file = await UploadedImage.findOne({ kind: "media-document", filename });
    if (!file) return res.status(404).json({ error: "Not found" });
    res.set("Content-Type", file.contentType);
    res.set("Cache-Control", "private, max-age=3600");
    res.send(Buffer.from(file.data));
  }),
);
