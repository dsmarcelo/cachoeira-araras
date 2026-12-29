"use client";

import { useEffect } from "react";
import { TRPCClientError } from "@trpc/client";
import type { AppRouter } from "@/server/api/root";
import { api, type RouterInputs } from "@/trpc/react";

/** Returns the API error code of a failed voucher lookup, when there is one. */
export function getVoucherLookupErrorCode(error: unknown) {
  return isTRPCClientError(error) ? error.data?.code : undefined;
}

/** Message to show a customer when a voucher lookup fails. */
export function getVoucherLookupErrorMessage(error: unknown) {
  switch (getVoucherLookupErrorCode(error)) {
    case "BAD_REQUEST":
      return isTRPCClientError(error)
        ? error.message
        : "Verifique os dados informados e tente novamente.";
    case "NOT_FOUND":
      return "Código ou telefone não encontrado. Verifique os dados e tente novamente.";
    case "TOO_MANY_REQUESTS":
      return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
    default:
      return "Não foi possível concluir a solicitação. Tente novamente.";
  }
}

function isTRPCClientError(error: unknown): error is TRPCClientError<AppRouter> {
  return error instanceof TRPCClientError;
}

function useRefreshSummaries(updatedCount: number, dataUpdatedAt: number) {
  const utils = api.useUtils();
  useEffect(() => {
    if (!updatedCount) return;
    void Promise.all([
      utils.voucher.getAdminVoucherSummary.invalidate(),
      utils.voucher.getTodaySummary.invalidate(),
      utils.voucher.getAdminSalesSummary.invalidate(),
    ]);
  }, [updatedCount, dataUpdatedAt, utils]);
}

export function useAdminVoucherPage(
  input: RouterInputs["voucher"]["findAdminPage"],
) {
  const query = api.voucher.findAdminPage.useQuery(input, {
    refetchOnWindowFocus: false,
  });
  useRefreshSummaries(query.data?.updatedCount ?? 0, query.dataUpdatedAt);
  return { ...query, error: query.error, refresh: query.refetch };
}

export function useTodayVoucherPage(
  input: RouterInputs["voucher"]["getTodayPage"],
  enabled = true,
) {
  const query = api.voucher.getTodayPage.useQuery(input, {
    enabled,
    refetchOnWindowFocus: false,
  });
  useRefreshSummaries(query.data?.updatedCount ?? 0, query.dataUpdatedAt);
  return { ...query, refresh: query.refetch };
}

export function useTodayOperationalPage(
  input: RouterInputs["voucher"]["getTodayOperationalPage"],
) {
  const query = api.voucher.getTodayOperationalPage.useQuery(input, {
    refetchOnWindowFocus: false,
  });
  return { ...query, refresh: query.refetch };
}

export function useAdminVoucherDetails(id: number, open: boolean) {
  const query = api.voucher.getAdminDetails.useQuery(
    { id },
    { enabled: open, refetchOnMount: "always" },
  );
  const utils = api.useUtils();
  useEffect(() => {
    if (!query.data?.updated) return;
    // Refresh local list snapshots, but leave page recovery to its bounded loader.
    void Promise.all([
      utils.voucher.findAdminPage.invalidate(),
      utils.voucher.getTodayPage.invalidate(),
      utils.voucher.getAdminVoucherSummary.invalidate(),
      utils.voucher.getTodaySummary.invalidate(),
    ]);
  }, [query.data?.updated, query.dataUpdatedAt, utils]);
  return {
    data: query.data,
    isLoading: query.isFetching,
    error: query.error,
    refresh: query.refetch,
  };
}
