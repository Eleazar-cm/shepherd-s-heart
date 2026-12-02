import { Schema, model, Types } from "mongoose";

export const AUXILIARY_GROUPS = [
  "choir", "ushering_hospitality", "media_publicity", "prayer_force", "protocol",
  "evangelism_followup", "church_pillars", "welfare", "golden_age", "lydia_ladies", "bible_study_teacher",
] as const;

export interface IAuxiliarySecretary {
  userId: Types.ObjectId;
  auxiliary: (typeof AUXILIARY_GROUPS)[number];
}

const auxiliarySecretarySchema = new Schema<IAuxiliarySecretary>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "Profile", required: true },
    auxiliary: { type: String, enum: AUXILIARY_GROUPS, required: true },
  },
  { timestamps: true },
);

export const AuxiliarySecretary = model<IAuxiliarySecretary>("AuxiliarySecretary", auxiliarySecretarySchema);
