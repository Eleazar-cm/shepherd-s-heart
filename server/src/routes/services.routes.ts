import { Router } from "express";
import { z } from "zod";
import { ServiceSchedule } from "../models/ServiceSchedule.js";
import { Event } from "../models/Event.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { canManageMembership } from "../services/roles.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

export const servicesRouter = Router();

const scheduleSchema = z.object({
  name: z.string().trim().min(1),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Time must be in HH:mm format"),
  active: z.boolean().optional(),
});

servicesRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const services = await ServiceSchedule.find().sort({ dayOfWeek: 1, time: 1 });
    res.json({ services });
  }),
);

servicesRouter.post(
  "/",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const parsed = scheduleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const service = await ServiceSchedule.create(parsed.data);
    res.status(201).json({ service });
  }),
);

servicesRouter.patch(
  "/:id",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const parsed = scheduleSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const service = await ServiceSchedule.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    if (!service) return res.status(404).json({ error: "Service not found" });
    res.json({ service });
  }),
);

servicesRouter.delete(
  "/:id",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const service = await ServiceSchedule.findByIdAndDelete(req.params.id);
    if (!service) return res.status(404).json({ error: "Service not found" });
    res.json({ ok: true });
  }),
);

const sessionSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD") });

// Find-or-create the Event representing this recurring service on a specific date,
// so attendance marking can reuse the existing Event/EventAttendance machinery.
servicesRouter.post(
  "/:id/session",
  requireAuth,
  requireCheck(canManageMembership),
  asyncHandler(async (req, res) => {
    const parsed = sessionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });

    const service = await ServiceSchedule.findById(req.params.id);
    if (!service) return res.status(404).json({ error: "Service not found" });

    const [year, month, day] = parsed.data.date.split("-").map(Number);
    const [hour, minute] = service.time.split(":").map(Number);
    const startTime = new Date(year, month - 1, day, hour, minute);

    const dayStart = new Date(year, month - 1, day, 0, 0, 0);
    const dayEnd = new Date(year, month - 1, day, 23, 59, 59, 999);

    let event = await Event.findOne({
      serviceScheduleId: service._id,
      startTime: { $gte: dayStart, $lte: dayEnd },
    });

    if (!event) {
      event = await Event.create({
        title: service.name,
        category: "service",
        startTime,
        serviceScheduleId: service._id,
      });
    }

    res.json({ event });
  }),
);
