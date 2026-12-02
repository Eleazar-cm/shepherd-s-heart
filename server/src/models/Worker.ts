import { Schema, model, Types } from "mongoose";

export const TRAINING_STATUSES = ["Certified", "In-Training", "Probation"] as const;

export interface IWorker {
  memberId: Types.ObjectId | null;
  department: string;
  rolePosition: string;
  commissionDate: Date | null;
  trainingStatus: (typeof TRAINING_STATUSES)[number];
  isVerified: boolean;
}

const workerSchema = new Schema<IWorker>({
  memberId: { type: Schema.Types.ObjectId, ref: "Member", default: null },
  department: { type: String, required: true },
  rolePosition: { type: String, required: true },
  commissionDate: { type: Date, default: null },
  trainingStatus: { type: String, enum: TRAINING_STATUSES, default: "Probation" },
  isVerified: { type: Boolean, default: false },
});

export const Worker = model<IWorker>("Worker", workerSchema);
