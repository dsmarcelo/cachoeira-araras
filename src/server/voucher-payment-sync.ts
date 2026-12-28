import "server-only";
import type { Voucher } from "@prisma/client";
import {
  createVoucherPaymentSync,
  syncAndReloadVoucher,
  syncDisplayedVoucherPage,
} from "./voucher-payment-sync-core";
import { db } from "./db";
import {
  getMercadoPagoPayment,
  searchMercadoPagoPaymentsByExternalReference,
} from "./mercadopago";
import { confirmVoucherPaymentByCode, findVoucherByCode } from "./voucher";
import { sendPaymentConversionEvents } from "./payment-conversion-events";
import { capturePaymentFlowException } from "@/lib/sentry/payment";

function reportSyncError(error: unknown, voucherCode: string) {
  capturePaymentFlowException(error, "confirm_voucher", { voucherCode });
}

// Bounded cooldown and concurrency are per process. Atomic database confirmation
// remains the authority across processes; no schema migration is needed.
const sync = createVoucherPaymentSync({
  getPayment: getMercadoPagoPayment,
  searchPayments: searchMercadoPagoPaymentsByExternalReference,
  confirmPayment: confirmVoucherPaymentByCode,
  sendConversionEvents: sendPaymentConversionEvents,
  onError: reportSyncError,
});

export async function syncVoucherPayment(
  voucher: Voucher,
  paymentId?: string,
  fresh = false,
) {
  return await syncAndReloadVoucher(voucher, {
    sync: (current) => sync(current, paymentId, fresh),
    reload: findVoucherByCode,
    onError: reportSyncError,
  });
}

export async function syncDisplayedVouchers(vouchers: Voucher[]) {
  return await syncDisplayedVoucherPage(vouchers, {
    sync,
    reload: (ids) => db.voucher.findMany({ where: { id: { in: ids } } }),
  });
}
