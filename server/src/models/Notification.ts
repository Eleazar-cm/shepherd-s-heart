import { Schema, model, Types } from "mongoose";

export interface INotification {
  userId: Types.ObjectId;
  title: string;
  body: string | null;
  category: string;
  link: string | null;
  readAt: Date | null;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "Profile", required: true },
    title: { type: String, required: true },
    body: { type: String, default: null },
    category: { type: String, default: "info" },
    link: { type: String, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

notificationSchema.index({ userId: 1, createdAt: -1 });

export const Notification = model<INotification>("Notification", notificationSchema);
