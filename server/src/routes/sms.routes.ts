import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { Member, CHURCH_FAMILIES } from "../models/Member.js";
import { SmsBroadcast, type ISmsBroadcast } from "../models/SmsBroadcast.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { attachScope } from "../middleware/attachScope.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { canManageMembership, isFamilyHead } from "../services/roles.service.js";
import { isEmailConfigured } from "../services/email.service.js";
import {
  calculateSmsSegments,
  classifyArkeselStatus,
  fetchArkeselBalance,
  fetchArkeselMessageReports,
  isSmsConfigured,
  normalizePhoneNumber,
  sendArkeselSms,
} from "../services/sms.service.js";

export const smsRouter = Router();

const sendSmsSchema = z
  .object({
    audience: z.enum(["all", ...CHURCH_FAMILIES]).optional(),
    memberIds: z
      .array(z.string().trim().regex(/^[a-f0-9]{24}$/i, "Invalid member id"))
      .min(1, "Select at least one member")
      .max(1000, "Too many members selected")
      .optional(),
    message: z.string().trim().min(1, "Message is required").max(480, "Message cannot exceed 480 characters"),
  })
  .refine((data) => Boolean(data.memberIds?.length) || Boolean(data.audience), {
    message: "Choose an audience or select members",
    path: ["audience"],
  });

function canAccessBroadcast(roles: Parameters<typeof canManageMembership>[0]): boolean {
  return canManageMembership(roles) || isFamilyHead(roles);
}

type BroadcastDoc = {
  status: ISmsBroadcast["status"];
  recipientCount: number;
  deliveredCount: number;
  failedCount: number;
  sandbox: boolean;
  providerMessageIds: string[];
  providerMessages: Array<{ id: string; recipient: string }>;
  rejectedNumbers: string[];
  failedNumbers: string[];
  statusCheckedAt: Date | null;
  save: () => Promise<unknown>;
};

// Ask Arkesel for the real delivery state of broadcasts that are not final yet.
async function refreshDeliveryStatuses(broadcasts: BroadcastDoc[]): Promise<void> {
  if (!isSmsConfigured()) return;
  const candidates = broadcasts
    .filter(
      (b) =>
        !b.sandbox &&
        b.status !== "delivered" &&
        b.status !== "failed" &&
        (b.providerMessageIds?.length ?? 0) > 0,
    )
    .slice(0, 20);
  if (candidates.length === 0) return;

  const ids = candidates.flatMap((b) => b.providerMessageIds);
  const reports = await fetchArkeselMessageReports(ids);
  if (reports.size === 0) return;

  for (const b of candidates) {
    const recipientById = new Map<string, string>();
    for (const m of b.providerMessages ?? []) {
      if (m.id && m.recipient) recipientById.set(m.id, m.recipient);
    }
    let delivered = 0;
    let failed = 0;
    let known = 0;
    const failedPhones: string[] = [];
    for (const id of b.providerMessageIds) {
      const state = classifyArkeselStatus(reports.get(id)?.status);
      if (!state) continue;
      known += 1;
      if (state === "delivered") delivered += 1;
      else if (state === "failed") {
        failed += 1;
        failedPhones.push(recipientById.get(id) || id);
      }
    }
    if (known === 0) continue;

    const accepted = b.providerMessageIds.length;
    const rejectedAtSend = b.rejectedNumbers ?? [];
    const invalid = Math.max(rejectedAtSend.length, b.recipientCount - accepted);
    const queued = Math.max(0, accepted - delivered - failed);
    const totalFailed = failed + invalid;

    let status: ISmsBroadcast["status"];
    if (queued === 0) {
      if (delivered === 0) status = "failed";
      else status = totalFailed === 0 ? "delivered" : "partial";
    } else {
      status = delivered > 0 || totalFailed > 0 ? "partial" : "queued";
    }

    b.deliveredCount = delivered;
    b.failedCount = totalFailed;
    b.failedNumbers = Array.from(new Set([...rejectedAtSend, ...failedPhones]));
    b.status = status;
    b.statusCheckedAt = new Date();
    await b.save();
  }
}

smsRouter.get(
  "/status",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    if (!canAccessBroadcast(req.user!.roles)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const scope = req.scope!;
    const fullAccess = canManageMembership(req.user!.roles);
    if (!fullAccess && scope.kind !== "family") {
      return res.status(403).json({ error: "Forbidden" });
    }

    const filter = fullAccess
      ? {}
      : {
          $or: [
            { audience: (scope as { kind: "family"; family: string }).family },
            { audience: "selected", senderUserId: req.user!.id },
          ],
        };
    const [history, balance] = await Promise.all([
      SmsBroadcast.find(filter).sort({ createdAt: -1 }).limit(50),
      fetchArkeselBalance(),
    ]);

    await refreshDeliveryStatuses(history);

    const todayStr = new Date().toDateString();
    let sent = 0;
    let partial = 0;
    let pending = 0;
    let failed = 0;
    let todays = 0;
    let creditsUsed = 0;

    for (const item of history) {
      const delivered = item.deliveredCount ?? 0;
      const itemFailed = item.failedCount ?? 0;
      sent += delivered;
      failed += itemFailed;
      if (item.status === "partial") partial += 1;
      if (item.status !== "delivered" && item.status !== "failed") {
        pending += Math.max(0, item.recipientCount - delivered - itemFailed);
      }
      creditsUsed += item.creditsUsed ?? 0;
      const createdAt = (item as { createdAt?: Date }).createdAt;
      if (createdAt && new Date(createdAt).toDateString() === todayStr) {
        todays += item.recipientCount;
      }
    }

    const total = sent + pending + failed;
    const successRate = total > 0 ? Math.round((sent / total) * 100) : 0;

    res.json({
      configured: isSmsConfigured(),
      emailConfigured: isEmailConfigured(),
      provider: "arkesel",
      senderId: env.ARKESEL_SENDER_ID,
      sandbox: env.ARKESEL_SANDBOX,
      balance,
      history,
      stats: { total, sent, partial, pending, failed, todays, creditsUsed, successRate },
    });
  }),
);

smsRouter.post(
  "/send",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    if (!canAccessBroadcast(req.user!.roles)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const parsed = sendSmsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    }

    const scope = req.scope!;
    const fullAccess = canManageMembership(req.user!.roles);
    const selectedIds = parsed.data.memberIds ?? [];
    const isSelected = selectedIds.length > 0;
    if (isSelected && parsed.data.audience) {
      return res.status(400).json({ error: "Send to an audience or to selected members, not both" });
    }

    if (!fullAccess) {
      if (scope.kind !== "family") {
        return res.status(403).json({ error: "Forbidden" });
      }
      if (isSelected) {
        const outside = await Member.countDocuments({
          _id: { $in: selectedIds },
          family: { $ne: scope.family },
        });
        if (outside > 0) {
          return res.status(403).json({ error: "Family heads can only message members in their assigned family" });
        }
      } else if (parsed.data.audience !== scope.family) {
        return res.status(403).json({ error: "Family heads can only broadcast to their assigned family" });
      }
    }

    if (!isSmsConfigured()) {
      return res.status(503).json({
        error: "SMS gateway is not configured. Add ARKESEL_API_KEY in server/.env to send real SMS.",
      });
    }

    const memberQuery: Record<string, unknown> = {
      phoneNumber: { $nin: [null, ""] },
      status: { $nin: ["Deceased", "Removed"] },
    };
    if (isSelected) {
      memberQuery._id = { $in: selectedIds };
    } else if (parsed.data.audience !== "all") {
      memberQuery.family = parsed.data.audience;
    }

    const members = await Member.find(memberQuery).select("phoneNumber");
    const uniquePhones = new Set<string>();
    const invalidNumbers: string[] = [];

    for (const m of members) {
      const normalized = normalizePhoneNumber(m.phoneNumber);
      if (normalized) uniquePhones.add(normalized);
      else invalidNumbers.push((m.phoneNumber ?? "").trim() || "(empty)");
    }
    const invalidCount = invalidNumbers.length;

    const recipients = Array.from(uniquePhones);
    if (recipients.length === 0) {
      return res.status(400).json({
        error: invalidCount > 0
          ? "The selected members do not have a valid phone number."
          : isSelected
            ? "The selected members do not have a phone number."
            : "No members with a phone number match the selected audience.",
      });
    }

    const segments = calculateSmsSegments(parsed.data.message);
    const result = await sendArkeselSms(recipients, parsed.data.message);

    const acceptedCount = result.acceptedCount ?? recipients.length;
    const ok = result.ok && acceptedCount > 0;
    const status = ok ? (invalidCount + result.rejectedCount > 0 ? "partial" : "queued") : "failed";
    const deliveredCount = 0;
    const failedCount = ok ? invalidCount + result.rejectedCount : recipients.length + invalidCount;
    const creditsUsed = ok && !env.ARKESEL_SANDBOX ? acceptedCount * segments : 0;
    const rejectionMessage = result.rejectedCount > 0
      ? `Arkesel rejected ${result.rejectedCount} number(s): ${result.rejectedNumbers.join(", ")}`
      : null;
    const rejectedAtSend = Array.from(new Set([...invalidNumbers, ...result.rejectedNumbers]));

    const broadcast = await SmsBroadcast.create({
      senderUserId: req.user!.id,
      senderName: req.user!.username,
      audience: isSelected ? "selected" : parsed.data.audience!,
      message: parsed.data.message,
      recipientCount: recipients.length + invalidCount,
      deliveredCount,
      failedCount,
      segments,
      creditsUsed,
      status,
      provider: "arkesel",
      providerBatchId: result.providerBatchId,
      providerMessageIds: result.providerMessageIds,
      providerMessages: result.providerMessages,
      rejectedNumbers: rejectedAtSend,
      failedNumbers: rejectedAtSend,
      statusCheckedAt: null,
      sandbox: env.ARKESEL_SANDBOX,
      errorMessage: result.errorMessage ?? rejectionMessage,
    });

    if (!ok) {
      return res.status(502).json({
        error: result.errorMessage ?? rejectionMessage ?? "SMS gateway failed to send broadcast",
        broadcast,
      });
    }

    const balance = await fetchArkeselBalance();
    res.status(201).json({ broadcast, balance });
  }),
);

smsRouter.post(
  "/:id/resend-failed",
  requireAuth,
  attachScope,
  asyncHandler(async (req, res) => {
    if (!canAccessBroadcast(req.user!.roles)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const id = req.params.id;
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return res.status(400).json({ error: "Invalid broadcast id" });
    }

    const scope = req.scope!;
    const fullAccess = canManageMembership(req.user!.roles);
    if (!fullAccess && scope.kind !== "family") {
      return res.status(403).json({ error: "Forbidden" });
    }

    const original = await SmsBroadcast.findById(id);
    if (!original) {
      return res.status(404).json({ error: "Broadcast not found" });
    }
    if (!fullAccess) {
      const family = (scope as { kind: "family"; family: string }).family;
      const allowed =
        original.audience === family ||
        (original.audience === "selected" && String(original.senderUserId) === req.user!.id);
      if (!allowed) return res.status(403).json({ error: "Forbidden" });
    }

    if (original.status !== "failed" && original.status !== "partial") {
      return res.status(400).json({ error: "Only failed or partial broadcasts can be resent" });
    }
    if (!isSmsConfigured()) {
      return res.status(503).json({
        error: "SMS gateway is not configured. Add ARKESEL_API_KEY in server/.env to send real SMS.",
      });
    }

    const failedList = Array.from(
      new Set((original.failedNumbers ?? []).map((n) => n.trim()).filter(Boolean)),
    );
    if (failedList.length === 0) {
      return res.status(400).json({ error: "This broadcast has no saved failed numbers to resend." });
    }

    const uniquePhones = new Set<string>();
    const invalidNumbers: string[] = [];
    for (const raw of failedList) {
      const normalized = normalizePhoneNumber(raw);
      if (normalized) uniquePhones.add(normalized);
      else invalidNumbers.push(raw);
    }
    const invalidCount = invalidNumbers.length;
    const recipients = Array.from(uniquePhones);
    if (recipients.length === 0) {
      return res.status(400).json({
        error: `The failed numbers are not valid phone numbers: ${invalidNumbers.join(", ")}`,
      });
    }

    const segments = calculateSmsSegments(original.message);
    const result = await sendArkeselSms(recipients, original.message);

    const acceptedCount = result.acceptedCount ?? recipients.length;
    const ok = result.ok && acceptedCount > 0;
    const status = ok ? (invalidCount + result.rejectedCount > 0 ? "partial" : "queued") : "failed";
    const deliveredCount = 0;
    const failedCount = ok ? invalidCount + result.rejectedCount : recipients.length + invalidCount;
    const creditsUsed = ok && !env.ARKESEL_SANDBOX ? acceptedCount * segments : 0;
    const rejectionMessage = result.rejectedCount > 0
      ? `Arkesel rejected ${result.rejectedCount} number(s): ${result.rejectedNumbers.join(", ")}`
      : null;
    const rejectedAtSend = Array.from(new Set([...invalidNumbers, ...result.rejectedNumbers]));

    const broadcast = await SmsBroadcast.create({
      senderUserId: req.user!.id,
      senderName: req.user!.username,
      audience: original.audience,
      message: original.message,
      recipientCount: recipients.length + invalidCount,
      deliveredCount,
      failedCount,
      segments,
      creditsUsed,
      status,
      provider: "arkesel",
      providerBatchId: result.providerBatchId,
      providerMessageIds: result.providerMessageIds,
      providerMessages: result.providerMessages,
      rejectedNumbers: rejectedAtSend,
      failedNumbers: rejectedAtSend,
      statusCheckedAt: null,
      sandbox: env.ARKESEL_SANDBOX,
      errorMessage: result.errorMessage ?? rejectionMessage,
    });

    if (!ok) {
      return res.status(502).json({
        error: result.errorMessage ?? rejectionMessage ?? "SMS gateway failed to send broadcast",
        broadcast,
      });
    }

    const balance = await fetchArkeselBalance();
    res.status(201).json({ broadcast, balance, skippedNumbers: invalidNumbers });
  }),
);
