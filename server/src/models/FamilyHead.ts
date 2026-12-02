import { Schema, model, Types } from "mongoose";
import { CHURCH_FAMILIES } from "./Member.js";

export interface IFamilyHead {
  userId: Types.ObjectId;
  family: (typeof CHURCH_FAMILIES)[number];
}

const familyHeadSchema = new Schema<IFamilyHead>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "Profile", required: true },
    family: { type: String, enum: CHURCH_FAMILIES, required: true },
  },
  { timestamps: true },
);

export const FamilyHead = model<IFamilyHead>("FamilyHead", familyHeadSchema);
