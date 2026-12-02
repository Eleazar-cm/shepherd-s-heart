import { Schema, model } from "mongoose";

export interface IDepartment {
  name: string;
}

const departmentSchema = new Schema<IDepartment>(
  { name: { type: String, required: true, unique: true, trim: true } },
  { timestamps: true },
);

export const Department = model<IDepartment>("Department", departmentSchema);
