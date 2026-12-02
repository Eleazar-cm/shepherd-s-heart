import type { NextFunction, Request, Response } from "express";
import type { Role } from "../models/UserRole.js";

/** Gate a route behind an exact set of allowed roles. */
export function requireRole(...allowed: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Missing token" });
    if (!req.user.roles.some((r) => allowed.includes(r))) {
      return res.status(403).json({ error: "Forbidden" });
    }
    next();
  };
}

/** Gate a route behind a predicate over the caller's roles (e.g. canManageAttendance). */
export function requireCheck(check: (roles: Role[]) => boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Missing token" });
    if (!check(req.user.roles)) return res.status(403).json({ error: "Forbidden" });
    next();
  };
}
