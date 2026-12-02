import nodemailer from "npm:nodemailer@6.9.16";

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
}

export async function sendEmail({ to, subject, text, html }: SendEmailInput) {
  const host = Deno.env.get("SMTP_HOST") ?? "smtp-relay.brevo.com";
  const port = Number(Deno.env.get("SMTP_PORT") ?? "587");
  const user = Deno.env.get("SMTP_USER");
  const pass = Deno.env.get("SMTP_PASS");
  const from = Deno.env.get("SMTP_FROM");

  if (!user || !pass) {
    throw new Error("SMTP is not configured (missing SMTP_USER/SMTP_PASS secrets)");
  }
  if (!from) {
    throw new Error("SMTP_FROM is not configured — set it to a sender verified in Brevo");
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: false, // STARTTLS on port 587
    auth: { user, pass },
  });

  await transporter.sendMail({ from, to, subject, text, html });
}
