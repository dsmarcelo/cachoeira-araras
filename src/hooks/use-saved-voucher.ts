"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { addCookieVoucher, removeCookieVouchers } from "@/app/lib";
import { getVoucherLookupErrorMessage } from "@/hooks/use-vouchers";
import { MAX_SAVED_VOUCHERS } from "@/lib/voucher/saved-voucher";
import { PAYMENT_UNAVAILABLE_MESSAGE } from "@/lib/voucher/lookup-result";
import { api, type RouterInputs, type RouterOutputs } from "@/trpc/react";

type VoucherAccess = RouterInputs["voucher"]["reconcilePublicPaymentStatus"];
type LookupResult = RouterOutputs["voucher"]["reconcilePublicPaymentStatus"];
export type SavedVoucherItem =
  RouterOutputs["voucher"]["refreshSavedVouchers"]["vouchers"][number];

type SingleVoucherView = Exclude<
  RouterOutputs["voucher"]["refreshSavedVoucher"],
  { type: "none" } | { type: "unavailable" }
>;

function toSingleVoucherView(item: SavedVoucherItem | undefined): SingleVoucherView | null {
  if (!item || item.type === "unavailable") return null;
  if (item.type === "phone-needed") {
    return { type: "phone-needed", code: item.code };
  }
  if (item.type === "paid" || item.type === "pending") {
    return {
      type: item.type,
      code: item.code,
      url: item.url,
      syncWarning: item.syncWarning,
    };
  }
  return {
    type: "no-pending-payment",
    code: item.code,
    syncWarning: item.syncWarning,
  };
}

function mergeVoucherItem(
  current: SavedVoucherItem[],
  incoming: SavedVoucherItem,
): SavedVoucherItem[] {
  const normalized = incoming.code.toLowerCase();
  const rest = current.filter((item) => item.code.toLowerCase() !== normalized);
  return [incoming, ...rest];
}

/**
 * Vouchers remembered by this browser: the most recent one, or every one with
 * `all`. Loads on mount and again when the tab becomes visible. The server reads saved phones from the httpOnly cookie
 * and never sends them here; only a phone typed on this page is kept in memory.
 */
export function useSavedVoucher({ all = false } = {}) {
  const { client } = api.useUtils();
  const [vouchers, setVouchers] = useState<SavedVoucherItem[]>([]);
  // Saved in the cookie, including the ones not loaded here.
  const [savedCount, setSavedCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);
  // Bought on this page: stays on screen even if a refresh fails.
  const purchaseRef = useRef<VoucherAccess | null>(null);
  // Only the latest change is applied, so a slow refresh cannot undo a newer one.
  const latestRef = useRef(0);

  const applyPrimaryResult = useCallback((result: LookupResult) => {
    if (result.type === "unavailable") {
      setWarning(result.syncWarning ?? PAYMENT_UNAVAILABLE_MESSAGE);
      setVouchers((current) =>
        current.filter(
          (item) =>
            !(
              item.code.toLowerCase() === result.code.toLowerCase() &&
              item.type === "phone-needed"
            ),
        ),
      );
      return;
    }

    setWarning(result.syncWarning);
    setVouchers((current) => {
      const existing = current.find(
        (item) => item.code.toLowerCase() === result.code.toLowerCase(),
      );
      const nextItem: SavedVoucherItem = {
        ...result,
        expiresAt:
          existing && "expiresAt" in existing ? existing.expiresAt : null,
        peopleCount:
          existing && "peopleCount" in existing ? existing.peopleCount : 0,
        voucherStatus:
          existing && "voucherStatus" in existing
            ? existing.voucherStatus
            : result.type === "paid"
              ? "valid"
              : "pending",
      };
      return mergeVoucherItem(current, nextItem);
    });
  }, []);

  /** Checks payment status of the loaded vouchers. Returns the primary item or null. */
  const refresh = useCallback(async () => {
    const request = ++latestRef.current;
    const purchase = purchaseRef.current;
    try {
      if (purchase) {
        const result =
          await client.voucher.reconcilePublicPaymentStatus.mutate(purchase);
        if (request !== latestRef.current) return null;
        applyPrimaryResult(result);
        setIsLoading(false);
        return result;
      }

      const refreshed = await client.voucher.refreshSavedVouchers.mutate({
        all,
      });
      if (request !== latestRef.current) return null;
      const nextVouchers = refreshed.vouchers;
      setVouchers(nextVouchers);
      setSavedCount(refreshed.savedCount);
      if (refreshed.removedCodes.length > 0) {
        // Only cleanup: if it fails, the next refresh tries again.
        removeCookieVouchers(refreshed.removedCodes).catch(() => undefined);
      }
      const first = nextVouchers[0];
      if (!first) {
        setWarning(null);
        setIsLoading(false);
        return null;
      }
      if (first.type === "unavailable") {
        setWarning(first.syncWarning ?? PAYMENT_UNAVAILABLE_MESSAGE);
      } else {
        setWarning("syncWarning" in first ? first.syncWarning : null);
      }
      setIsLoading(false);
      return first;
    } catch (error) {
      if (request !== latestRef.current) return null;
      setIsLoading(false);
      throw error;
    }
  }, [all, applyPrimaryResult, client]);

  /** Removes one voucher from this browser. */
  const forgetOne = useCallback(async (code: string) => {
    await removeCookieVouchers([code]);
    latestRef.current += 1;
    if (purchaseRef.current?.code.toLowerCase() === code.toLowerCase()) {
      purchaseRef.current = null;
    }
    setVouchers((current) =>
      current.filter((item) => item.code.toLowerCase() !== code.toLowerCase()),
    );
    setSavedCount((count) => Math.max(count - 1, 0));
    // Only one voucher is loaded here, so the next saved one has to be fetched.
    if (!all) {
      await refresh().catch((error: unknown) =>
        setWarning(getVoucherLookupErrorMessage(error)),
      );
    }
  }, [all, refresh]);

  /** Shows and saves a voucher that was just bought on this page. */
  const rememberPurchase = useCallback(
    async (access: VoucherAccess, checkoutUrl: string) => {
      latestRef.current += 1;
      purchaseRef.current = access;
      applyPrimaryResult({
        type: "pending",
        code: access.code,
        url: checkoutUrl,
        syncWarning: null,
      });
      setSavedCount((count) => Math.min(count + 1, MAX_SAVED_VOUCHERS));
      await addCookieVoucher(access.code, access.phone);
    },
    [applyPrimaryResult],
  );

  /** Shows a voucher whose phone was just confirmed. */
  const confirm = useCallback(
    (result: LookupResult) => {
      latestRef.current += 1;
      applyPrimaryResult(result);
    },
    [applyPrimaryResult],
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

  const voucher = toSingleVoucherView(vouchers[0]);

  return {
    vouchers,
    savedCount,
    voucher,
    isLoading,
    warning,
    refresh,
    rememberPurchase,
    confirm,
    forgetOne,
  };
}
