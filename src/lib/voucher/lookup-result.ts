interface VoucherLookup {
  /** Status from the voucher itself; absent when it was removed during the lookup. */
  voucherStatus?: string;
  successUrl: string | null;
  checkoutUrl: string | null;
}

/**
 * Decides what the lookup form shows. Payment is offered only for a pending
 * voucher: staff can activate one without a payment, and it must not be paid again.
 */
export function getVoucherLookupOutcome(lookup: VoucherLookup) {
  if (lookup.successUrl) {
    return { type: "paid", url: lookup.successUrl } as const;
  }
  if (lookup.voucherStatus && lookup.voucherStatus !== "pending") {
    return { type: "no-pending-payment" } as const;
  }
  if (lookup.voucherStatus === "pending" && lookup.checkoutUrl) {
    return { type: "pending", url: lookup.checkoutUrl } as const;
  }
  return { type: "unavailable" } as const;
}
