import { Router } from "express";
import { z } from "zod";
import { FinancialLedger, LEDGER_STREAMS, LEDGER_TYPES, EXPENSE_CATEGORIES, AUX_SECRETARY_STREAMS, FAMILY_HEAD_STREAMS, RESTRICTED_STAFF_STREAMS, LEDGER_AGE_GROUPS } from "../models/FinancialLedger.js";
import { FinancialInquiry } from "../models/FinancialInquiry.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireCheck } from "../middleware/requireRole.js";
import { canWriteFinance, canManageFinanceInquiries, isAuxSecretary, isFamilyHead } from "../services/roles.service.js";
import { asyncHandler } from "../middleware/errorHandler.js";

export const financeRouter = Router();

// Pledge/Pastor's Appreciation/Welfare/Contribution/Others are reserved for Family Heads and
// Auxiliary Secretaries — a general Staff/Finance writer (anyone but Admin) can't see or touch them.
function isRestrictedStaffFinance(roles: string[]): boolean {
  return canWriteFinance(roles as Parameters<typeof canWriteFinance>[0]) && !roles.includes("admin");
}
function isRestrictedStream(streamType: string | null | undefined): boolean {
  return !!streamType && (RESTRICTED_STAFF_STREAMS as readonly string[]).includes(streamType);
}

const ledgerBaseSchema = z.object({
  memberId: z.string().nullish(),
  amount: z.coerce.number(),
  type: z.enum(LEDGER_TYPES).default("income"),
  streamType: z.enum(LEDGER_STREAMS).nullish(),
  expenseCategory: z.enum(EXPENSE_CATEGORIES).nullish(),
  ageGroup: z.enum(LEDGER_AGE_GROUPS).nullish(),
  description: z.string().trim().max(300).nullish(),
  dateRecorded: z.coerce.date().optional(),
});

const ledgerSchema = ledgerBaseSchema.superRefine((data, ctx) => {
  if (data.type === "income" && !data.streamType) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Stream is required for income entries", path: ["streamType"] });
  }
  if (data.type === "expense" && !data.expenseCategory) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Category is required for expense entries", path: ["expenseCategory"] });
  }
});

financeRouter.get(
  "/ledger",
  requireAuth,
  asyncHandler(async (req, res) => {
    const entries = await FinancialLedger.find().sort({ dateRecorded: -1 });
    const visible = isRestrictedStaffFinance(req.user!.roles)
      ? entries.filter((e) => !(e.type === "income" && isRestrictedStream(e.streamType)))
      : entries;
    res.json({ entries: visible });
  }),
);

financeRouter.post(
  "/ledger",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = ledgerSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });

    const roles = req.user!.roles;
    if (!canWriteFinance(roles)) {
      // Auxiliary Secretaries and Family Heads (with no broader finance permission) may only
      // record income entries in their own handful of allowed streams.
      const isAllowedAuxEntry =
        isAuxSecretary(roles) &&
        parsed.data.type === "income" &&
        !!parsed.data.streamType &&
        (AUX_SECRETARY_STREAMS as readonly string[]).includes(parsed.data.streamType);
      const isAllowedFamilyHeadEntry =
        isFamilyHead(roles) &&
        parsed.data.type === "income" &&
        !!parsed.data.streamType &&
        (FAMILY_HEAD_STREAMS as readonly string[]).includes(parsed.data.streamType);
      if (!isAllowedAuxEntry && !isAllowedFamilyHeadEntry) return res.status(403).json({ error: "Forbidden" });
    } else if (isRestrictedStaffFinance(roles) && parsed.data.type === "income" && isRestrictedStream(parsed.data.streamType)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const entry = await FinancialLedger.create(parsed.data);
    res.status(201).json({ entry });
  }),
);

financeRouter.patch(
  "/ledger/:id",
  requireAuth,
  requireCheck(canWriteFinance),
  asyncHandler(async (req, res) => {
    const parsed = ledgerBaseSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });

    const existing = await FinancialLedger.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Ledger entry not found" });
    if (isRestrictedStaffFinance(req.user!.roles) && (isRestrictedStream(existing.streamType) || isRestrictedStream(parsed.data.streamType))) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const entry = await FinancialLedger.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    res.json({ entry });
  }),
);

financeRouter.delete(
  "/ledger/:id",
  requireAuth,
  requireCheck(canWriteFinance),
  asyncHandler(async (req, res) => {
    const existing = await FinancialLedger.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Ledger entry not found" });
    if (isRestrictedStaffFinance(req.user!.roles) && isRestrictedStream(existing.streamType)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    await FinancialLedger.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  }),
);

const inquirySchema = z.object({
  ledgerId: z.string().nullish(),
  pastorId: z.string(),
  message: z.string().trim().min(1),
});

financeRouter.get(
  "/inquiries",
  requireAuth,
  requireCheck(canManageFinanceInquiries),
  asyncHandler(async (_req, res) => {
    const inquiries = await FinancialInquiry.find().sort({ createdAt: -1 });
    res.json({ inquiries });
  }),
);

financeRouter.post(
  "/inquiries",
  requireAuth,
  requireCheck(canManageFinanceInquiries),
  asyncHandler(async (req, res) => {
    const parsed = inquirySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const inquiry = await FinancialInquiry.create(parsed.data);
    res.status(201).json({ inquiry });
  }),
);

financeRouter.patch(
  "/inquiries/:id",
  requireAuth,
  requireCheck(canManageFinanceInquiries),
  asyncHandler(async (req, res) => {
    const parsed = inquirySchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
    const inquiry = await FinancialInquiry.findByIdAndUpdate(req.params.id, parsed.data, { new: true });
    if (!inquiry) return res.status(404).json({ error: "Inquiry not found" });
    res.json({ inquiry });
  }),
);
