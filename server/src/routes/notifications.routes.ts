import { Router } from "express";
import { Notification } from "../models/Notification.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { asyncHandler } from "../middleware/errorHandler.js";

export const notificationsRouter = Router();

notificationsRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const notifications = await Notification.find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(30);
    res.json({ notifications });
  }),
);

notificationsRouter.patch(
  "/mark-all-read",
  requireAuth,
  asyncHandler(async (req, res) => {
    await Notification.updateMany({ userId: req.user!.id, readAt: null }, { readAt: new Date() });
    res.json({ ok: true });
  }),
);
