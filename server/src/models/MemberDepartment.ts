import { Schema, model, Types } from "mongoose";

export interface IMemberDepartment {
  memberId: Types.ObjectId;
  departmentId: Types.ObjectId;
}

const memberDepartmentSchema = new Schema<IMemberDepartment>(
  {
    memberId: { type: Schema.Types.ObjectId, ref: "Member", required: true },
    departmentId: { type: Schema.Types.ObjectId, ref: "Department", required: true },
  },
  { timestamps: true },
);

memberDepartmentSchema.index({ memberId: 1, departmentId: 1 }, { unique: true });

export const MemberDepartment = model<IMemberDepartment>("MemberDepartment", memberDepartmentSchema);
