import "server-only";
import { unstable_rethrow } from "next/navigation";
import { findVoucherByCode, findVoucherByPreferenceId } from "./voucher";
import { getMercadoPagoPreference } from "./mercadopago";
import { syncVoucherPayment } from "./voucher-payment-sync";
import { createCustomerVoucherLoader } from "./load-customer-voucher-core";
import {
  capturePaymentFlowException,
  flushPaymentFlowEvents,
} from "@/lib/sentry/payment";

export const loadCustomerVoucher = createCustomerVoucherLoader({
  findByCode: findVoucherByCode,
  findByPreferenceId: findVoucherByPreferenceId,
  getPreference: getMercadoPagoPreference,
  syncPayment: syncVoucherPayment,
  onPreferenceError: (error, preferenceId) =>
    capturePaymentFlowException(error, "fetch_preference", { preferenceId }),
  onLoadError: async (error, context) => {
    capturePaymentFlowException(error, "payment_return", context);
    await flushPaymentFlowEvents();
  },
  rethrowControlFlow: unstable_rethrow,
});
