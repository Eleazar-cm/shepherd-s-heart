import { Schema, model, Types } from "mongoose";

export interface IEvent {
  title: string;
  description: string | null;
  location: string | null;
  category: string | null;
  startTime: Date;
  endTime: Date | null;
  serviceScheduleId: Types.ObjectId | null;
  leader: string | null;
}

const eventSchema = new Schema<IEvent>(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    location: { type: String, default: null },
    category: { type: String, default: null },
    startTime: { type: Date, required: true },
    endTime: { type: Date, default: null },
    serviceScheduleId: { type: Schema.Types.ObjectId, ref: "ServiceSchedule", default: null },
    leader: { type: String, default: null },
  },
  { timestamps: true },
);

eventSchema.index({ startTime: 1 });

export const Event = model<IEvent>("Event", eventSchema);
