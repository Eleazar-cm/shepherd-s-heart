import { Schema, model, Types } from "mongoose";

export const SMS_STATUSES = ["queued", "delivered", "partial", "failed", "sent", "pending"] as const;

export interface ISmsBroadcast {
  senderUserId: Types.ObjectId;
  senderName: string;
  audience: string;
  message: string;
  recipientCount: number;
  deliveredCount: number;
  failedCount: number;
  segments: number;
  creditsUsed: number;
  status: (typeof SMS_STATUSES)[number];
  provider: string;
  providerBatchId: string | null;
  providerMessageIds: string[];
  providerMessages: Array<{ id: string; recipient: string }>;
  rejectedNumbers: string[];
  failedNumbers: string[];
  statusCheckedAt: Date | null;
  sandbox: boolean;
  errorMessage: string | null;
}

const smsBroadcastSchema = new Schema<ISmsBroadcast>(
  {
    senderUserId: { type: Schema.Types.ObjectId, ref: "Profile", required: true },
    senderName: { type: String, required: true, trim: true },
    audience: { type: String, required: true, trim: true },
    message: { type: String, required: true, maxlength: 480 },
    recipientCount: { type: Number, required: true, min: 0 },
    deliveredCount: { type: Number, default: 0, min: 0 },
    failedCount: { type: Number, default: 0, min: 0 },
    segments: { type: Number, default: 1, min: 1 },
    creditsUsed: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: SMS_STATUSES, required: true },
    provider: { type: String, default: "arkesel" },
    providerBatchId: { type: String, default: null },
    providerMessageIds: { type: [String], default: [] },
    providerMessages: {
      type: [
        new Schema(
          { id: { type: String, required: true }, recipient: { type: String, default: "" } },
          { _id: false },
        ),
      ],
      default: [],
    },
    rejectedNumbers: { type: [String], default: [] },
    failedNumbers: { type: [String], default: [] },
    statusCheckedAt: { type: Date, default: null },
    sandbox: { type: Boolean, default: false },
    errorMessage: { type: String, default: null },
  },
  { timestamps: true },
);

smsBroadcastSchema.index({ createdAt: -1 });
smsBroadcastSchema.index({ audience: 1, createdAt: -1 });

export const SmsBroadcast = model<ISmsBroadcast>("SmsBroadcast", smsBroadcastSchema);
