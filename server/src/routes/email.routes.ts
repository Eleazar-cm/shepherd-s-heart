import { Router } from "express";
import { z } from "zod";
import { Member, CHURCH_FAMILIES } from "../models/Member.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { attachScope } from "../middleware/attachScope.js";
import { requireRole } from "../middleware/requireRole.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { canManageMembership, isFamilyHead } from "../services/roles.service.js";
import { getEmailConfigError, sendEmail, sendEmailBatch } from "../services/email.service.js";

export const emailRouter = Router();

const sendSchema = z.object({
  to: z.union([z.string(), z.array(z.string())]),
  subject: z.string().trim().min(1),
  text: z.string().optional(),
  html: z.string().optional(),
});

const broadcastSchema = z.object({
  audience: z.enum(["all", ...CHURCH_FAMILIES]),
  subject: z.string().trim().min(1).max(200).default("A message from CBC Akotolante"),
  message: z.string().trim().min(1, "Message is required").max(2000),
});

emailRouter.post(
  "/send",
  requireAuth,
  requireRole("admin", "pastor", "staff"),
  asyncHandler(async (req, res) => {
    const parsed = sendSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    if (!parsed.data.text && !parsed.data.html) {
      return res.status(400).json({ error: "text or html is required" });
    }
    const configErr = getEmailConfigError();
    if (configErr) return res.status(503).json({ error: configErr });

    await sendEmail(parsed.data);
    res.json({ ok: true });
  }),
);

emailRouter.post(
  "/broadcast",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    const fullAccess = canManageMembership(req.user!.roles);
    if (!fullAccess && !isFamilyHead(req.user!.roles)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const parsed = broadcastSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    }

    const scope = req.scope!;
    if (!fullAccess) {
      if (scope.kind !== "family" || parsed.data.audience !== scope.family) {
        return res.status(403).json({ error: "Family heads can only broadcast to their assigned family" });
      }
    }

    const configErr = getEmailConfigError();
    if (configErr) return res.status(503).json({ error: configErr });

    const memberQuery: Record<string, unknown> = {
      email: { $nin: [null, ""] },
      status: { $nin: ["Deceased", "Removed"] },
    };
    if (parsed.data.audience !== "all") {
      memberQuery.family = parsed.data.audience;
    }

    const members = await Member.find(memberQuery).select("firstName email");
    const seen = new Set<string>();
    const recipients: Array<{ firstName: string; email: string }> = [];
    for (const m of members) {
      const addr = m.email?.trim().toLowerCase();
      if (!addr || seen.has(addr)) continue;
      seen.add(addr);
      recipients.push({ firstName: m.firstName, email: addr });
    }

    if (recipients.length === 0) {
      return res.status(400).json({ error: "No members with an email match the selected audience." });
    }

    const result = await sendEmailBatch(
      recipients.map((r) => ({
        to: r.email,
        subject: parsed.data.subject,
        text: `Hi ${r.firstName},\n\n${parsed.data.message}`,
      })),
    );

    if (result.sent === 0 && result.failed > 0) {
      return res.status(502).json({
        error: result.errors[0] ?? "Failed to send emails",
        ...result,
        total: recipients.length,
      });
    }

    res.json({ ...result, total: recipients.length });
  }),
);
