"use client";

import { useEffect } from "react";
import VoucherLoadError from "@/app/_components/voucher-load-error";
import { capturePaymentFlowException } from "@/lib/sentry/payment";

/** Keeps render failures after checkout inside the site, with a way to retry. */
export default function PaymentReturnError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  // `reset` only re-renders the failed payload; `unstable_retry` also refetches
  // the server data before resetting the boundary.
  unstable_retry: () => void;
}) {
  useEffect(() => {
    capturePaymentFlowException(
      error,
      "payment_return",
      error.digest ? { digest: error.digest } : undefined,
    );
  }, [error]);

  return <VoucherLoadError onRetry={unstable_retry} />;
}
