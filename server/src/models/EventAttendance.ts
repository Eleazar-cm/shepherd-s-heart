import { Schema, model, Types } from "mongoose";

export interface IEventAttendance {
  eventId: Types.ObjectId;
  memberId: Types.ObjectId;
  present: boolean;
}

const eventAttendanceSchema = new Schema<IEventAttendance>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true },
    memberId: { type: Schema.Types.ObjectId, ref: "Member", required: true },
    present: { type: Boolean, default: true },
  },
  { timestamps: true },
);

eventAttendanceSchema.index({ eventId: 1, memberId: 1 }, { unique: true });

export const EventAttendance = model<IEventAttendance>("EventAttendance", eventAttendanceSchema);
