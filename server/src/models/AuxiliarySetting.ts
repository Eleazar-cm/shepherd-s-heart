import { Schema, model } from "mongoose";

export interface IAuxiliarySetting {
  keyName: string;
  displayName: string;
}

const auxiliarySettingSchema = new Schema<IAuxiliarySetting>(
  {
    keyName: { type: String, required: true, unique: true },
    displayName: { type: String, required: true },
  },
  { timestamps: true },
);

export const AuxiliarySetting = model<IAuxiliarySetting>("AuxiliarySetting", auxiliarySettingSchema);
