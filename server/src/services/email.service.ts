import nodemailer from "nodemailer";
import { env } from "../config/env.js";

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
}

export function isEmailConfigured(): boolean {
  return Boolean(env.SMTP_USER?.trim() && env.SMTP_PASS?.trim() && env.SMTP_FROM?.trim());
}

export function getEmailConfigError(): string | null {
  if (!env.SMTP_USER?.trim() || !env.SMTP_PASS?.trim()) {
    return "SMTP is not configured (missing SMTP_USER/SMTP_PASS)";
  }
  if (!env.SMTP_FROM?.trim()) {
    return "SMTP_FROM is not configured — set it to a sender verified in Brevo";
  }
  return null;
}

function createEmailTransporter() {
  const err = getEmailConfigError();
  if (err) throw new Error(err);

  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false, // STARTTLS on port 587
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });
}

export async function sendEmail({ to, subject, text, html }: SendEmailInput) {
  const transporter = createEmailTransporter();
  await transporter.sendMail({ from: env.SMTP_FROM, to, subject, text, html });
}

export async function sendEmailBatch(messages: SendEmailInput[]): Promise<{
  sent: number;
  failed: number;
  errors: string[];
}> {
  const transporter = createEmailTransporter();
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const msg of messages) {
    try {
      await transporter.sendMail({ from: env.SMTP_FROM, ...msg });
      sent += 1;
    } catch (err) {
      failed += 1;
      if (errors.length < 5) {
        errors.push(err instanceof Error ? err.message : "Failed to send email");
      }
    }
  }

  return { sent, failed, errors };
}
