import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Profile } from "../models/Profile.js";
import { UserRole } from "../models/UserRole.js";
import { sortRoles } from "../services/roles.service.js";
import { getScopeContext } from "../services/scope.service.js";
import { signToken, requireAuth } from "../middleware/requireAuth.js";
import { asyncHandler } from "../middleware/errorHandler.js";

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1),
  pin: z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits"),
});

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    }
    const { username, pin } = parsed.data;

    const profile = await Profile.findOne({ username });
    if (!profile) return res.status(401).json({ error: "Invalid username or PIN" });

    const ok = await bcrypt.compare(pin, profile.pinHash);
    if (!ok) return res.status(401).json({ error: "Invalid username or PIN" });

    const roleRows = await UserRole.find({ userId: profile._id });
    const roles = sortRoles(roleRows.map((r) => r.role));

    const user = { id: profile._id.toString(), username: profile.username, roles };
    const token = signToken(user);

    res.json({
      token,
      user: { ...user, displayName: profile.displayName },
    });
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const profile = await Profile.findById(req.user!.id);
    if (!profile) return res.status(404).json({ error: "User not found" });
    res.json({
      user: {
        id: profile._id.toString(),
        username: profile.username,
        displayName: profile.displayName,
        roles: req.user!.roles,
      },
    });
  }),
);

authRouter.get(
  "/me/scope",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = await getScopeContext(req.user!);
    res.json({ scope });
  }),
);
