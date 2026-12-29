"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  addCookieVoucher,
  deleteCookieVoucher,
  removeCookieVoucher,
} from "@/app/lib";
import {
  getVoucherLookupErrorCode,
  getVoucherLookupErrorMessage,
} from "@/hooks/use-vouchers";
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
 * All vouchers remembered by this browser. Loads on mount and again when the
 * tab becomes visible. The server reads saved phones from the httpOnly cookie
 * and never sends them here; only a phone typed on this page is kept in memory.
 */
export function useSavedVoucher() {
  const { client } = api.useUtils();
  const [vouchers, setVouchers] = useState<SavedVoucherItem[]>([]);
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

  const forget = useCallback(async () => {
    await deleteCookieVoucher();
    latestRef.current += 1;
    purchaseRef.current = null;
    setVouchers([]);
    setWarning(null);
  }, []);

  const forgetOne = useCallback(async (code: string) => {
    await removeCookieVoucher(code);
    latestRef.current += 1;
    if (purchaseRef.current?.code.toLowerCase() === code.toLowerCase()) {
      purchaseRef.current = null;
    }
    setVouchers((current) =>
      current.filter((item) => item.code.toLowerCase() !== code.toLowerCase()),
    );
  }, []);

  /** Checks payment status for all saved vouchers. Returns the primary item or null. */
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

      const { vouchers: nextVouchers } =
        await client.voucher.refreshSavedVouchers.mutate();
      if (request !== latestRef.current) return null;
      setVouchers(nextVouchers);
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
      if (!purchase && getVoucherLookupErrorCode(error) === "NOT_FOUND") {
        await forget();
        return null;
      }
      throw error;
    }
  }, [applyPrimaryResult, client, forget]);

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
    voucher,
    isLoading,
    warning,
    refresh,
    rememberPurchase,
    confirm,
    forgetOne,
    forget,
  };
}
