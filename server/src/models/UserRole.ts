import { Schema, model, Types } from "mongoose";

export const ROLES = [
  "admin",
  "staff",
  "pastor",
  "finance",
  "family_head",
  "aux_secretary",
  "guest_preacher",
  "media_publicity",
] as const;

export type Role = (typeof ROLES)[number];

export interface IUserRole {
  userId: Types.ObjectId;
  role: Role;
}

const userRoleSchema = new Schema<IUserRole>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "Profile", required: true },
    role: { type: String, enum: ROLES, required: true },
  },
  { timestamps: true },
);

userRoleSchema.index({ userId: 1, role: 1 }, { unique: true });

export const UserRole = model<IUserRole>("UserRole", userRoleSchema);
