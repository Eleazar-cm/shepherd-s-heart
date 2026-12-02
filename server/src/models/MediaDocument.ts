import { Schema, model, Types } from "mongoose";

export const MEDIA_CATEGORIES = ["Sermons", "Bible Study", "Newsletters", "Forms", "Other"] as const;
export const MEDIA_TYPES = ["document", "video", "image", "audio"] as const;

export interface IMediaDocument {
  title: string;
  description: string | null;
  category: (typeof MEDIA_CATEGORIES)[number];
  type: (typeof MEDIA_TYPES)[number];
  fileUrl: string | null;
  externalUrl: string | null;
  uploadedBy: Types.ObjectId | null;
}

const mediaDocumentSchema = new Schema<IMediaDocument>(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    category: { type: String, enum: MEDIA_CATEGORIES, required: true, default: "Other" },
    type: { type: String, enum: MEDIA_TYPES, required: true },
    fileUrl: { type: String, default: null },
    externalUrl: { type: String, default: null },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "Profile", default: null },
  },
  { timestamps: true },
);

export const MediaDocument = model<IMediaDocument>("MediaDocument", mediaDocumentSchema);
