import { Schema, model, Types } from "mongoose";

export interface IYearlyTheme {
  year: number;
  theme: string;
  scripture: string | null;
  description: string | null;
  imageUrl: string | null;
  createdBy: Types.ObjectId | null;
}

const yearlyThemeSchema = new Schema<IYearlyTheme>(
  {
    year: { type: Number, required: true, unique: true },
    theme: { type: String, required: true },
    scripture: { type: String, default: null },
    description: { type: String, default: null },
    imageUrl: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "Profile", default: null },
  },
  { timestamps: true },
);

export const YearlyTheme = model<IYearlyTheme>("YearlyTheme", yearlyThemeSchema);
