import type { Voucher } from "@prisma/client";
import type { PreferenceResponse } from "mercadopago/dist/clients/preference/commonTypes";
import type { SyncResult } from "./voucher-payment-sync-core.ts";

export type CustomerVoucherIdentifier =
  | { code: string }
  | { preferenceId: string };

// The preference id and voucher code open the voucher page, so neither may be
// added here: this is sent to error monitoring.
type LoadErrorContext = {
  lookupType: "code" | "preference";
  paymentId?: string;
};

type Dependencies = {
  findByCode: (code: string) => Promise<Voucher | null>;
  findByPreferenceId: (preferenceId: string) => Promise<Voucher | null>;
  getPreference: (preferenceId: string) => Promise<PreferenceResponse | null>;
  syncPayment: (
    voucher: Voucher,
    paymentId: string | undefined,
    fresh: boolean,
  ) => Promise<SyncResult>;
  onPreferenceError: (error: unknown, preferenceId: string) => void;
  captureLoadError: (error: unknown, context: LoadErrorContext) => void;
  flushEvents: () => Promise<void>;
  /** Runs a task once the response is sent, so reporting never delays it. */
  runAfterResponse: (task: () => Promise<void>) => void;
  /** Rethrows framework control-flow errors (redirect, notFound, ...). */
  rethrowControlFlow: (error: unknown) => void;
};

/**
 * Builds the loader behind every customer voucher page. It resolves to `null`
 * when the link is invalid, unverifiable or matches no voucher, and to
 * `{ loadError: true }` when an unexpected error kept us from finding out.
 */
export function createCustomerVoucherLoader(dependencies: Dependencies) {
  async function load(
    identifier: CustomerVoucherIdentifier,
    paymentId?: string,
  ) {
    if ("code" in identifier && !paymentId) return null;
    const voucher =
      "code" in identifier
        ? await dependencies.findByCode(identifier.code)
        : await dependencies.findByPreferenceId(identifier.preferenceId);
    if (!voucher || voucher.deletedAt) return null;
    let preferenceError = false;
    const preference = await dependencies
      .getPreference(voucher.preference_id)
      .catch((error: unknown) => {
        preferenceError = true;
        dependencies.onPreferenceError(error, voucher.preference_id);
        return null;
      });
    if (preference && preference.external_reference !== voucher.code)
      return null;
    const result = await dependencies.syncPayment(voucher, paymentId, true);
    // Short voucher codes alone cannot grant access to customer details when
    // Mercado Pago is unavailable. A previously stored payment id can. The result
    // is the same as for an unknown code, so it does not reveal which codes exist.
    if (
      "code" in identifier &&
      result.syncError === "unavailable" &&
      paymentId !== voucher.payment_id
    )
      return null;
    if (result.syncError === "invalid_payment" || result.voucher.deletedAt)
      return null;
    return {
      ...result,
      loadError: false as const,
      preference,
      syncWarning:
        result.syncError || preferenceError
          ? "Não foi possível atualizar o pagamento agora. Tente novamente em instantes."
          : null,
    };
  }

  /** Reporting is best effort: it must never replace the recovery screen. */
  function report(error: unknown, context: LoadErrorContext) {
    try {
      dependencies.captureLoadError(error, context);
      dependencies.runAfterResponse(async () => {
        try {
          await dependencies.flushEvents();
        } catch {
          console.error("Failed to flush voucher load error");
        }
      });
    } catch {
      console.error("Failed to report voucher load error");
    }
  }

  return async function loadCustomerVoucher(
    identifier: CustomerVoucherIdentifier,
    paymentId?: string,
  ) {
    try {
      return await load(identifier, paymentId);
    } catch (error) {
      dependencies.rethrowControlFlow(error);
      report(error, {
        lookupType: "code" in identifier ? "code" : "preference",
        ...(paymentId && { paymentId }),
      });
      return { loadError: true as const };
    }
  };
}
