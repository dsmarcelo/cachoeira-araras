import "server-only";

import twilio from "twilio";

import { env } from "@/env";

const WHATSAPP_FROM = "whatsapp:+14155238886";

function removeExtra9(phoneNumber: string): string {
  const digits = phoneNumber.replace(/\D/g, "");
  if (digits.startsWith("62") && digits.length >= 5) {
    return digits.slice(0, 2) + digits.slice(3);
  }
  return digits;
}

function getTwilioClient() {
  const accountSid = env.TWILIO_ACCOUNT_SID;
  const authToken = env.TWILIO_AUTH_TOKEN;

  if (!accountSid?.startsWith("AC") || !authToken) {
    console.warn("Twilio is not configured. Skipping WhatsApp notification.");
    return null;
  }

  return twilio(accountSid, authToken);
}

export type WhatsAppSendResult =
  | { success: true }
  | { success: false; skipped: true; reason: "TWILIO_NOT_CONFIGURED" };

/** Sends a WhatsApp message via Twilio. Skips gracefully when Twilio is not configured. */
export async function sendWhatsAppMessage({
  phone,
  body,
}: {
  phone: string;
  body: string;
}): Promise<WhatsAppSendResult> {
  const client = getTwilioClient();
  if (!client) {
    return {
      success: false,
      skipped: true,
      reason: "TWILIO_NOT_CONFIGURED",
    };
  }

  await client.messages.create({
    body,
    from: WHATSAPP_FROM,
    to: `whatsapp:+55${removeExtra9(phone)}`,
  });

  return { success: true };
}
