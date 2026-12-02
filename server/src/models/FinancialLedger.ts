import { Schema, model, Types } from "mongoose";

export const LEDGER_STREAMS = [
  "Tithe", "Offering", "Project Offering", "Pledge", "Seed Faith",
  "Pastor's Appreciation", "Welfare", "Children Service Offering", "Donation", "Others", "Contribution",
] as const;
export const LEDGER_TYPES = ["income", "expense"] as const;
export const EXPENSE_CATEGORIES = ["Utilities", "Maintenance", "Salaries", "Supplies", "Missions", "Other"] as const;
export const LEDGER_AGE_GROUPS = ["youth", "adult", "joint_service"] as const;

/** The only income streams an Auxiliary Secretary (no broader finance permission) may record. */
export const AUX_SECRETARY_STREAMS = ["Pledge", "Pastor's Appreciation", "Welfare", "Donation"] as const;

/** A Family Head (no broader finance permission) may only record contributions — no category choice. */
export const FAMILY_HEAD_STREAMS = ["Contribution"] as const;

/**
 * Reserved for Family Heads / Auxiliary Secretaries — a general Staff/Finance writer (not Admin)
 * may not record income in these streams, to keep the two sides of the books separate.
 */
export const RESTRICTED_STAFF_STREAMS = ["Pledge", "Pastor's Appreciation", "Welfare", "Contribution", "Others"] as const;

export interface IFinancialLedger {
  memberId: Types.ObjectId | null;
  amount: number;
  type: (typeof LEDGER_TYPES)[number];
  streamType: (typeof LEDGER_STREAMS)[number] | null;
  expenseCategory: (typeof EXPENSE_CATEGORIES)[number] | null;
  ageGroup: (typeof LEDGER_AGE_GROUPS)[number] | null;
  description: string | null;
  dateRecorded: Date;
}

const financialLedgerSchema = new Schema<IFinancialLedger>({
  memberId: { type: Schema.Types.ObjectId, ref: "Member", default: null },
  amount: { type: Number, required: true },
  type: { type: String, enum: LEDGER_TYPES, required: true, default: "income" },
  streamType: { type: String, enum: LEDGER_STREAMS, default: null },
  expenseCategory: { type: String, enum: EXPENSE_CATEGORIES, default: null },
  ageGroup: { type: String, enum: LEDGER_AGE_GROUPS, default: null },
  description: { type: String, default: null },
  dateRecorded: { type: Date, default: Date.now },
});

export const FinancialLedger = model<IFinancialLedger>("FinancialLedger", financialLedgerSchema);
