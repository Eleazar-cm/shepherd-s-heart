import { Schema, model, Types } from "mongoose";

export interface IFinancialInquiry {
  ledgerId: Types.ObjectId | null;
  pastorId: Types.ObjectId;
  message: string;
  isResolved: boolean;
}

const financialInquirySchema = new Schema<IFinancialInquiry>(
  {
    ledgerId: { type: Schema.Types.ObjectId, ref: "FinancialLedger", default: null },
    pastorId: { type: Schema.Types.ObjectId, ref: "Profile", required: true },
    message: { type: String, required: true },
    isResolved: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const FinancialInquiry = model<IFinancialInquiry>("FinancialInquiry", financialInquirySchema);
