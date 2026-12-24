import { env } from "../config/env.js";

export function isSmsConfigured(): boolean {
  return Boolean(env.ARKESEL_API_KEY?.trim());
}

/**
 * Normalize local Ghana or international phone strings into E.164 (`+233...`).
 * Returns null when the input has too few or too many digits to be dialable.
 */
export function normalizePhoneNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[\s()-]/g, "");
  if (!cleaned) return null;

  if (cleaned.startsWith("+")) {
    const digits = cleaned.slice(1).replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) return null;
    return `+${digits}`;
  }

  const digits = cleaned.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 10) {
    return `+233${digits.slice(1)}`;
  }
  if (digits.startsWith("233") && digits.length === 12) {
    return `+${digits}`;
  }
  if (digits.length < 9 || digits.length > 15) return null;
  return `+${digits}`;
}

export function calculateSmsSegments(message: string): number {
  return Math.max(1, Math.ceil(message.length / 160));
}

export async function fetchArkeselBalance(): Promise<number | null> {
  if (!isSmsConfigured()) return null;
  try {
    const res = await fetch("https://sms.arkesel.com/api/v2/clients/balance-details", {
      headers: { "api-key": env.ARKESEL_API_KEY!.trim() },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as {
      status?: string;
      data?: { sms_balance?: number | string };
    } | null;
    if (body?.status !== "success") return null;
    const raw = body.data?.sms_balance;
    if (raw === undefined || raw === null) return null;
    const num = Number(String(raw).replace(/,/g, ""));
    return Number.isFinite(num) ? num : null;
  } catch {
    return null;
  }
}

export interface SendSmsResult {
  ok: boolean;
  providerBatchId: string | null;
  acceptedCount: number | null;
  rejectedCount: number;
  rejectedNumbers: string[];
  errorMessage: string | null;
}

export async function sendArkeselSms(recipients: string[], message: string): Promise<SendSmsResult> {
  if (!isSmsConfigured()) {
    throw new Error("SMS provider is not configured (missing ARKESEL_API_KEY in server/.env)");
  }

  const payload = {
    sender: env.ARKESEL_SENDER_ID || "CBC Akotol",
    message,
    recipients,
    sandbox: env.ARKESEL_SANDBOX,
  };

  try {
    const res = await fetch("https://sms.arkesel.com/api/v2/sms/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": env.ARKESEL_API_KEY!.trim(),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    const body = (await res.json().catch(() => null)) as {
      status?: string;
      message?: string;
      data?: Array<{ id?: string; recipient?: string }> | { id?: string };
    } | null;

    if (!res.ok || body?.status !== "success") {
      return {
        ok: false,
        providerBatchId: null,
        acceptedCount: null,
        rejectedCount: 0,
        rejectedNumbers: [],
        errorMessage: body?.message || `Arkesel API error (HTTP ${res.status})`,
      };
    }

    // Arkesel returns one data entry per recipient when it gives recipient details.
    // Entries without an id were rejected by the gateway and are not sent.
    let batchId: string | null = null;
    let acceptedCount: number | null = null;
    let rejectedNumbers: string[] = [];
    if (Array.isArray(body.data)) {
      const entries = body.data;
      const withId = entries.filter((e) => typeof e?.id === "string" && e.id.length > 0);
      batchId = withId[0]?.id ?? null;
      const hasRecipientDetails = entries.some((e) => typeof e?.recipient === "string");
      if (hasRecipientDetails) {
        acceptedCount = withId.length;
        rejectedNumbers = entries
          .filter((e) => !(typeof e?.id === "string" && e.id.length > 0))
          .map((e) => (typeof e?.recipient === "string" ? e.recipient : "unknown"));
      }
    } else {
      batchId = body.data?.id ?? null;
    }
    return {
      ok: true,
      providerBatchId: batchId,
      acceptedCount,
      rejectedCount: rejectedNumbers.length,
      rejectedNumbers,
      errorMessage: null,
    };
  } catch (err) {
    return {
      ok: false,
      providerBatchId: null,
      acceptedCount: null,
      rejectedCount: 0,
      rejectedNumbers: [],
      errorMessage: err instanceof Error ? err.message : "Failed to reach SMS gateway",
    };
  }
}
