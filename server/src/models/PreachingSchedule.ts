import { Schema, model, Types } from "mongoose";

export const FAMILY_PILLARS = ["shalom", "jireh", "mysterio", "rapha"] as const;
export const PREACHING_AUDIENCES = ["youth_service", "main_service"] as const;

export interface IPreachingSchedule {
  serviceDate: Date;
  audience: (typeof PREACHING_AUDIENCES)[number];
  serviceLabel: string | null;
  topic: string;
  scripture: string | null;
  preacherName: string;
  preacherUserId: Types.ObjectId | null;
  isGuest: boolean;
  family: (typeof FAMILY_PILLARS)[number] | null;
  leader: string | null;
  leaderMemberId: Types.ObjectId | null;
  preacherMemberId: Types.ObjectId | null;
  gaReader: string | null;
  gaReaderMemberId: Types.ObjectId | null;
  notes: string | null;
  createdBy: Types.ObjectId | null;
  eventId: Types.ObjectId | null;
  materialUrl: string | null;
}

const preachingScheduleSchema = new Schema<IPreachingSchedule>(
  {
    serviceDate: { type: Date, required: true },
    audience: { type: String, enum: PREACHING_AUDIENCES, required: true, default: "youth_service" },
    serviceLabel: { type: String, default: null },
    topic: { type: String, required: true },
    scripture: { type: String, default: null },
    preacherName: { type: String, required: true },
    preacherUserId: { type: Schema.Types.ObjectId, ref: "Profile", default: null },
    isGuest: { type: Boolean, default: false },
    family: { type: String, enum: FAMILY_PILLARS, default: null },
    leader: { type: String, default: null },
    leaderMemberId: { type: Schema.Types.ObjectId, ref: "Member", default: null },
    preacherMemberId: { type: Schema.Types.ObjectId, ref: "Member", default: null },
    gaReader: { type: String, default: null },
    gaReaderMemberId: { type: Schema.Types.ObjectId, ref: "Member", default: null },
    notes: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "Profile", default: null },
    eventId: { type: Schema.Types.ObjectId, ref: "Event", default: null },
    materialUrl: { type: String, default: null },
  },
  { timestamps: true },
);

preachingScheduleSchema.index({ serviceDate: 1 });

export const PreachingSchedule = model<IPreachingSchedule>("PreachingSchedule", preachingScheduleSchema);
