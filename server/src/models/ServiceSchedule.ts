import { Schema, model } from "mongoose";

export interface IServiceSchedule {
  name: string;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  time: string; // "HH:mm", 24h
  active: boolean;
}

const serviceScheduleSchema = new Schema<IServiceSchedule>(
  {
    name: { type: String, required: true, trim: true },
    dayOfWeek: { type: Number, required: true, min: 0, max: 6 },
    time: { type: String, required: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const ServiceSchedule = model<IServiceSchedule>("ServiceSchedule", serviceScheduleSchema);
