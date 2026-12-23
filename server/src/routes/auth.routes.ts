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

// Simple in-memory failed-login tracker, keyed by username. It resets on a
// successful login or when the block expires, and it clears on server restart.
const MAX_FAILED_TRIES = 5;
const BLOCK_MS = 15 * 60 * 1000;
const failedLogins = new Map<string, { failed: number; blockedUntil: number }>();

export function resetLoginRateLimit() {
  failedLogins.clear();
}

function recordFailedLogin(username: string) {
  const entry = failedLogins.get(username);
  const failed = (entry?.failed ?? 0) + 1;
  if (failed >= MAX_FAILED_TRIES) {
    failedLogins.set(username, { failed, blockedUntil: Date.now() + BLOCK_MS });
  } else {
    failedLogins.set(username, { failed, blockedUntil: entry?.blockedUntil ?? 0 });
  }
}

function isLoginBlocked(username: string): boolean {
  const entry = failedLogins.get(username);
  if (!entry || entry.blockedUntil === 0) return false;
  if (Date.now() >= entry.blockedUntil) {
    failedLogins.delete(username);
    return false;
  }
  return true;
}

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

    if (isLoginBlocked(username)) {
      return res.status(429).json({ error: "Too many wrong tries. Try again in 15 minutes." });
    }

    const profile = await Profile.findOne({ username });
    if (!profile) {
      recordFailedLogin(username);
      return res.status(401).json({ error: "Invalid username or PIN" });
    }

    const ok = await bcrypt.compare(pin, profile.pinHash);
    if (!ok) {
      recordFailedLogin(username);
      return res.status(401).json({ error: "Invalid username or PIN" });
    }

    failedLogins.delete(username);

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
