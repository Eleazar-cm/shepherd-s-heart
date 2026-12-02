import { Schema, model, Types } from "mongoose";

export interface IGroupMember {
  groupId: Types.ObjectId;
  memberId: Types.ObjectId;
}

const groupMemberSchema = new Schema<IGroupMember>(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "Group", required: true },
    memberId: { type: Schema.Types.ObjectId, ref: "Member", required: true },
  },
  { timestamps: true },
);

groupMemberSchema.index({ groupId: 1, memberId: 1 }, { unique: true });

export const GroupMember = model<IGroupMember>("GroupMember", groupMemberSchema);
