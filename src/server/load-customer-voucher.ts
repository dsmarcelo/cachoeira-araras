import "server-only";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { findVoucherByCode, findVoucherByPreferenceId } from "./voucher";
import { getMercadoPagoPreference } from "./mercadopago";
import { syncVoucherPayment } from "./voucher-payment-sync";
import { createCustomerVoucherLoader } from "./load-customer-voucher-core";
import {
  capturePaymentFlowException,
  capturePaymentReturnException,
  flushPaymentFlowEvents,
} from "@/lib/sentry/payment";

export const loadCustomerVoucher = createCustomerVoucherLoader({
  findByCode: findVoucherByCode,
  findByPreferenceId: findVoucherByPreferenceId,
  getPreference: getMercadoPagoPreference,
  syncPayment: syncVoucherPayment,
  onPreferenceError: (error, preferenceId) =>
    capturePaymentFlowException(error, "fetch_preference", { preferenceId }),
  captureLoadError: capturePaymentReturnException,
  flushEvents: flushPaymentFlowEvents,
  runAfterResponse: after,
  rethrowControlFlow: unstable_rethrow,
});
