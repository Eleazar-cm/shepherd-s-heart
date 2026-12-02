import type { NextFunction, Request, Response } from "express";
import { PreachingSchedule } from "../models/PreachingSchedule.js";
import { isPastorOrAdmin } from "../services/roles.service.js";
import { asyncHandler } from "./errorHandler.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      scheduleEntry?: InstanceType<typeof PreachingSchedule>;
    }
  }
}

export function requireOwnGuestSlot(param = "scheduleId") {
  return asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    const entry = await PreachingSchedule.findById(req.params[param]);
    if (!entry) return res.status(404).json({ error: "Schedule entry not found" });

    if (isPastorOrAdmin(req.user!.roles)) {
      req.scheduleEntry = entry;
      return next();
    }

    const isOwner = entry.isGuest && entry.preacherUserId?.toString() === req.user!.id;
    const notExpired = new Date() <= new Date(entry.serviceDate);
    if (!isOwner || !notExpired) return res.status(403).json({ error: "Forbidden" });

    req.scheduleEntry = entry;
    next();
  });
}
