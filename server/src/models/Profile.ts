import { Schema, model, Types } from "mongoose";

export interface IProfile {
  username: string;
  pinHash: string;
  pinPlaintext: string;
  displayName: string | null;
  avatarUrl: string | null;
  phone: string | null;
  memberId: Types.ObjectId | null;
}

const profileSchema = new Schema<IProfile>(
  {
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    pinHash: { type: String, required: true },
    pinPlaintext: { type: String, required: true },
    displayName: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    phone: { type: String, default: null },
    // One account per member. No `default` here on purpose — a sparse unique index only
    // excludes documents where the field is entirely absent, not ones explicitly set to
    // null, so unlinked profiles must omit the field rather than store `memberId: null`.
    memberId: { type: Schema.Types.ObjectId, ref: "Member", unique: true, sparse: true },
  },
  { timestamps: true },
);

export const Profile = model<IProfile>("Profile", profileSchema);
