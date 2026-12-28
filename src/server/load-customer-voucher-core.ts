import type { Voucher } from "@prisma/client";
import type { PreferenceResponse } from "mercadopago/dist/clients/preference/commonTypes";
import type { SyncResult } from "./voucher-payment-sync-core.ts";

export type CustomerVoucherIdentifier =
  | { code: string }
  | { preferenceId: string };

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
  /** Reports an unexpected failure. Must never reject. */
  onLoadError: (
    error: unknown,
    context: Record<string, string>,
  ) => Promise<void>;
  /** Rethrows framework control-flow errors (redirect, notFound, ...). */
  rethrowControlFlow: (error: unknown) => void;
};

/**
 * Builds the loader behind every customer voucher page. It resolves to `null`
 * only when the link is invalid or the voucher does not exist, and to
 * `{ loadError: true }` when we could not find out.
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
    if (result.syncError === "invalid_payment" || result.voucher.deletedAt)
      return null;
    // Short voucher codes alone cannot grant access to customer details when
    // the payment link cannot be verified. A previously stored payment id can.
    if (
      "code" in identifier &&
      result.syncError === "unavailable" &&
      paymentId !== voucher.payment_id
    )
      return { loadError: true as const };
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

  return async function loadCustomerVoucher(
    identifier: CustomerVoucherIdentifier,
    paymentId?: string,
  ) {
    try {
      return await load(identifier, paymentId);
    } catch (error) {
      dependencies.rethrowControlFlow(error);
      await dependencies.onLoadError(error, {
        ...("code" in identifier
          ? { voucherCode: identifier.code }
          : { preferenceId: identifier.preferenceId }),
        ...(paymentId && { paymentId }),
      });
      return { loadError: true as const };
    }
  };
}
