import mongoose from "mongoose";
import { env } from "./env.js";

// Hide the password when logging the connection string.
function safeUri(uri: string): string {
  return uri.replace(/\/\/([^:@/]+):([^@/]+)@/, "//$1:***@");
}

export async function connectDb(uri: string = env.MONGODB_URI) {
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${safeUri(uri)}`);
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
