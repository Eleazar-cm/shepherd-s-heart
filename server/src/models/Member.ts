import { Schema, model } from "mongoose";

export const CHURCH_FAMILIES = ["SHALOM", "JIREH", "MYSTERIO", "RAPHA"] as const;
export const MEMBER_STATUSES = ["Active", "Inactive", "Dormant", "Deceased", "Removed"] as const;
export const AGE_GROUPS = ["youth", "adult"] as const;

export interface IMember {
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  email: string | null;
  family: (typeof CHURCH_FAMILIES)[number] | null;
  status: (typeof MEMBER_STATUSES)[number];
  gender: string | null;
  maritalStatus: string | null;
  dateOfBirth: Date | null;
  occupation: string | null;
  address: string | null;
  photoUrl: string | null;
  churchRole: string | null;
  ageGroup: (typeof AGE_GROUPS)[number] | null;
}

const memberSchema = new Schema<IMember>(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    phoneNumber: { type: String, default: null },
    email: { type: String, default: null },
    family: { type: String, enum: CHURCH_FAMILIES, default: null },
    status: { type: String, enum: MEMBER_STATUSES, default: "Active" },
    gender: { type: String, default: null },
    maritalStatus: { type: String, default: null },
    dateOfBirth: { type: Date, default: null },
    occupation: { type: String, default: null },
    address: { type: String, default: null },
    photoUrl: { type: String, default: null },
    churchRole: { type: String, default: null },
    ageGroup: { type: String, enum: AGE_GROUPS, default: null },
  },
  { timestamps: true },
);

memberSchema.index({ status: 1 });
memberSchema.index({ family: 1 });

export const Member = model<IMember>("Member", memberSchema);
