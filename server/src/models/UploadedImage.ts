import { Schema, model } from "mongoose";

export const UPLOAD_KINDS = ["member-photo", "theme-image", "media-document", "sermon-material"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export interface IUploadedImage {
  kind: UploadKind;
  filename: string;
  contentType: string;
  size: number;
  data: Buffer;
}

const uploadedImageSchema = new Schema<IUploadedImage>(
  {
    kind: { type: String, enum: UPLOAD_KINDS, required: true },
    filename: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: true },
);

uploadedImageSchema.index({ kind: 1, filename: 1 }, { unique: true });

export const UploadedImage = model<IUploadedImage>("UploadedImage", uploadedImageSchema);
