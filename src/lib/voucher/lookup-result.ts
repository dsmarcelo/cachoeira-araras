export const NO_PENDING_PAYMENT_MESSAGE =
  "Este voucher não tem pagamento pendente. Apresente o código na entrada ou fale com a nossa equipe.";
export const PAYMENT_UNAVAILABLE_MESSAGE =
  "Não foi possível abrir o pagamento agora. Tente novamente em instantes.";

interface VoucherLookup {
  voucherStatus: string;
  successUrl: string | null;
  checkoutUrl: string | null;
}

/**
 * Decides what a voucher lookup shows. Payment is offered only for a pending
 * voucher: staff can activate one without a payment, and it must not be paid again.
 */
export function getVoucherLookupOutcome(lookup: VoucherLookup) {
  if (lookup.successUrl) {
    return { type: "paid", url: lookup.successUrl } as const;
  }
  if (lookup.voucherStatus !== "pending") {
    return { type: "no-pending-payment" } as const;
  }
  return lookup.checkoutUrl
    ? ({ type: "pending", url: lookup.checkoutUrl } as const)
    : ({ type: "unavailable" } as const);
}
