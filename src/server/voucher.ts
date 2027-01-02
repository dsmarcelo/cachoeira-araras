import "server-only";

import { type Prisma } from "@prisma/client";

import { db } from "@/server/db";

import { retryDatabaseRead } from "./database-read-retry";
import {
  confirmVoucherPayment,
  type ConfirmVoucherPaymentInput,
  type VoucherPaymentResult,
} from "./voucher-payment-confirmation";

export async function findVoucherByCode(code: string) {
  return await db.voucher.findFirst({
    where: {
      code,
    },
  });
}

export async function findVoucherByPreferenceId(preferenceId: string) {
  return await db.voucher.findFirst({
    where: {
      preference_id: preferenceId,
    },
  });
}

export async function updateVoucherByCode(
  code: string,
  data: Prisma.VoucherUpdateInput,
) {
  return await db.voucher.update({
    where: {
      code,
    },
    data,
  });
}

export async function updateVoucherByPreferenceId(
  preferenceId: string,
  data: Prisma.VoucherUpdateInput,
) {
  return await db.voucher.update({
    where: {
      preference_id: preferenceId,
    },
    data,
  });
}

/**
 * Confirms a payment reported by the webhook. Voucher reads are retried while the
 * database is unreachable. The update runs at most once per delivery.
 */
export async function processVoucherPaymentWebhook({
  code,
  paymentId,
  paymentStatus,
}: ConfirmVoucherPaymentInput): Promise<VoucherPaymentResult> {
  return await confirmVoucherPayment(
    { code, paymentId, paymentStatus },
    {
      findVoucher: (code) => retryDatabaseRead(() => findVoucherByCode(code)),
      updateMany: (args) => db.voucher.updateMany(args),
    },
  );
}

export async function confirmVoucherPaymentByCode({
  code,
  paymentId,
  paymentStatus,
}: ConfirmVoucherPaymentInput): Promise<VoucherPaymentResult> {
  return await confirmVoucherPayment(
    { code, paymentId, paymentStatus },
    { findVoucher: findVoucherByCode, updateMany: (args) => db.voucher.updateMany(args) },
  );
}
