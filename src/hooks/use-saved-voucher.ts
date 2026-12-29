"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { addCookieVoucher, deleteCookieVoucher } from "@/app/lib";
import {
  getVoucherLookupErrorCode,
  getVoucherLookupErrorMessage,
} from "@/hooks/use-vouchers";
import { PAYMENT_UNAVAILABLE_MESSAGE } from "@/lib/voucher/lookup-result";
import { api, type RouterInputs, type RouterOutputs } from "@/trpc/react";

type VoucherAccess = RouterInputs["voucher"]["reconcilePublicPaymentStatus"];
type LookupResult = RouterOutputs["voucher"]["reconcilePublicPaymentStatus"];
type SavedResult = Exclude<
  RouterOutputs["voucher"]["refreshSavedVoucher"],
  { type: "none" }
>;

/**
 * The voucher remembered by this browser. It loads on mount and again when the
 * tab becomes visible. The server reads the saved phone from the cookie and
 * never sends it here; only a phone typed on this page is kept, in memory.
 */
export function useSavedVoucher() {
  const { client } = api.useUtils();
  const [voucher, setVoucher] = useState<Exclude<
    SavedResult,
    { type: "unavailable" }
  > | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  // Bought on this page: stays on screen even if a refresh fails.
  const purchaseRef = useRef<VoucherAccess | null>(null);
  // Only the latest change is applied, so a slow refresh cannot undo a newer one.
  const latestRef = useRef(0);

  const show = useCallback((result: SavedResult) => {
    if (result.type === "unavailable") {
      setWarning(result.syncWarning ?? PAYMENT_UNAVAILABLE_MESSAGE);
      setVoucher((current) =>
        current?.type === "phone-needed" ? null : current,
      );
      return;
    }
    setWarning("syncWarning" in result ? result.syncWarning : null);
    setVoucher(result);
  }, []);

  const forget = useCallback(async () => {
    await deleteCookieVoucher();
    latestRef.current += 1;
    purchaseRef.current = null;
    setVoucher(null);
    setWarning(null);
  }, []);

  /** Checks the payment again. Returns null when there is nothing left to show. */
  const refresh = useCallback(async () => {
    const request = ++latestRef.current;
    const purchase = purchaseRef.current;
    try {
      const result = purchase
        ? await client.voucher.reconcilePublicPaymentStatus.mutate(purchase)
        : await client.voucher.refreshSavedVoucher.mutate();
      if (request !== latestRef.current) return null;
      if (result.type === "none") {
        setVoucher(null);
        setWarning(null);
        return null;
      }
      show(result);
      return result;
    } catch (error) {
      if (request !== latestRef.current) return null;
      // The saved voucher no longer matches, so stop asking for it.
      if (!purchase && getVoucherLookupErrorCode(error) === "NOT_FOUND") {
        await forget();
        return null;
      }
      throw error;
    }
  }, [client, forget, show]);

  /** Shows and saves a voucher that was just bought on this page. */
  const rememberPurchase = useCallback(
    async (access: VoucherAccess, checkoutUrl: string) => {
      latestRef.current += 1;
      purchaseRef.current = access;
      show({
        type: "pending",
        code: access.code,
        url: checkoutUrl,
        syncWarning: null,
      });
      await addCookieVoucher(access.code, access.phone);
    },
    [show],
  );

  /** Shows a voucher whose phone was just confirmed. */
  const confirm = useCallback(
    (result: LookupResult) => {
      latestRef.current += 1;
      show(result);
    },
    [show],
  );

  useEffect(() => {
    function refreshOnScreen() {
      refresh().catch((error: unknown) =>
        setWarning(getVoucherLookupErrorMessage(error)),
      );
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") refreshOnScreen();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    refreshOnScreen();
    return () =>
      document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [refresh]);

  return { voucher, warning, refresh, rememberPurchase, confirm, forget };
}
