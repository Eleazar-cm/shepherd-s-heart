import { Schema, model, Types } from "mongoose";

export const REQUEST_TYPES = ["Member_Removal", "Worker_Appointment"] as const;

export interface IApprovalQueue {
  initiatedById: Types.ObjectId;
  targetMemberId: Types.ObjectId | null;
  type: (typeof REQUEST_TYPES)[number];
  details: Record<string, unknown> | null;
  isPending: boolean;
}

const approvalQueueSchema = new Schema<IApprovalQueue>(
  {
    initiatedById: { type: Schema.Types.ObjectId, ref: "Profile", required: true },
    targetMemberId: { type: Schema.Types.ObjectId, ref: "Member", default: null },
    type: { type: String, enum: REQUEST_TYPES, required: true },
    details: { type: Schema.Types.Mixed, default: null },
    isPending: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const ApprovalQueue = model<IApprovalQueue>("ApprovalQueue", approvalQueueSchema);
