import { Schema, model } from "mongoose";

export interface IReminderLog {
  reminderKey: string;
  triggerType: string;
  payload: Record<string, unknown> | null;
}

const reminderLogSchema = new Schema<IReminderLog>(
  {
    reminderKey: { type: String, required: true, unique: true },
    triggerType: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

export const ReminderLog = model<IReminderLog>("ReminderLog", reminderLogSchema);
