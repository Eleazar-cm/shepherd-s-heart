import { Schema, model } from "mongoose";
import { AUXILIARY_GROUPS } from "./AuxiliarySecretary.js";

export const GROUP_SERVICES = ["youth_service", "main_service", "general"] as const;

export interface IGroup {
  name: string;
  description: string | null;
  category: string | null;
  leader: string | null;
  meetingDay: string | null;
  meetingTime: string | null;
  location: string | null;
  auxiliary: (typeof AUXILIARY_GROUPS)[number] | null;
  service: (typeof GROUP_SERVICES)[number];
}

const groupSchema = new Schema<IGroup>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    category: { type: String, default: null },
    leader: { type: String, default: null },
    meetingDay: { type: String, default: null },
    meetingTime: { type: String, default: null },
    location: { type: String, default: null },
    auxiliary: { type: String, enum: AUXILIARY_GROUPS, default: null },
    service: { type: String, enum: GROUP_SERVICES, required: true },
  },
  { timestamps: true },
);

groupSchema.index({ auxiliary: 1 }, { unique: true, partialFilterExpression: { auxiliary: { $type: "string" } } });

export const Group = model<IGroup>("Group", groupSchema);
