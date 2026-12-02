import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

function sign(filename: string, exp: number): string {
  return createHmac("sha256", env.UPLOADS_SIGNING_SECRET).update(`${filename}:${exp}`).digest("hex");
}

/** Mint a signed path (relative to /api) with an expiry, mirroring Supabase's createSignedUrl. */
export function signMemberPhotoPath(filename: string, expiresInSeconds = ONE_YEAR_SECONDS): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const sig = sign(filename, exp);
  return `/api/uploads/member-photos/${filename}?exp=${exp}&sig=${sig}`;
}

export function verifyMemberPhotoSignature(filename: string, exp: string | undefined, sig: string | undefined): boolean {
  if (!exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;

  const expected = sign(filename, expNum);
  const expectedBuf = Buffer.from(expected, "hex");
  const actualBuf = Buffer.from(sig, "hex");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

function signMediaDocument(filename: string, exp: number): string {
  return createHmac("sha256", env.UPLOADS_SIGNING_SECRET).update(`media-doc:${filename}:${exp}`).digest("hex");
}

/** Long-lived signed path for Documents & Media library files — these are meant to stay browsable, not time-boxed. */
export function signMediaDocumentPath(filename: string, expiresInSeconds = ONE_YEAR_SECONDS): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const sig = signMediaDocument(filename, exp);
  return `/api/media-documents/file/${filename}?exp=${exp}&sig=${sig}`;
}

export function verifyMediaDocumentSignature(filename: string, exp: string | undefined, sig: string | undefined): boolean {
  if (!exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;

  const expected = signMediaDocument(filename, expNum);
  const expectedBuf = Buffer.from(expected, "hex");
  const actualBuf = Buffer.from(sig, "hex");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

function signSermonMaterial(filename: string, exp: number): string {
  return createHmac("sha256", env.UPLOADS_SIGNING_SECRET).update(`sermon:${filename}:${exp}`).digest("hex");
}

/** Time-boxed signed path for guest-preacher sermon materials — expiry is caller-supplied (tied to the service date), not a long-lived default. */
export function signSermonMaterialPath(filename: string, expiresInSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + Math.max(expiresInSeconds, 0);
  const sig = signSermonMaterial(filename, exp);
  return `/api/sermon-materials/${filename}?exp=${exp}&sig=${sig}`;
}

export function verifySermonMaterialSignature(filename: string, exp: string | undefined, sig: string | undefined): boolean {
  if (!exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;

  const expected = signSermonMaterial(filename, expNum);
  const expectedBuf = Buffer.from(expected, "hex");
  const actualBuf = Buffer.from(sig, "hex");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}
