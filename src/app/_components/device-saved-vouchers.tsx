"use client";

import { useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCcw,
  Ticket,
  Trash2,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type { SavedVoucherItem } from "@/hooks/use-saved-voucher";
import { getVoucherLookupErrorMessage } from "@/hooks/use-vouchers";
import {
  NO_PENDING_PAYMENT_MESSAGE,
  PAYMENT_UNAVAILABLE_MESSAGE,
} from "@/lib/voucher/lookup-result";
import type { RouterOutputs } from "@/trpc/react";

import VoucherPhoneConfirmation from "./voucher-phone-confirmation";

function formatVisitDate(date: Date | string | null | undefined) {
  if (!date) return null;
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;
  const day = String(parsed.getUTCDate()).padStart(2, "0");
  const month = String(parsed.getUTCMonth() + 1).padStart(2, "0");
  const year = parsed.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function StatusBadge({ item }: { item: SavedVoucherItem }) {
  if (item.type === "paid") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-positive-green/20 px-2.5 py-1 text-xs font-semibold text-green-300">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Pago
      </span>
    );
  }
  if (item.type === "pending") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-200">
        <Clock className="h-3.5 w-3.5" />
        Aguardando pagamento
      </span>
    );
  }
  if (item.type === "phone-needed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-primary-400/20 px-2.5 py-1 text-xs font-semibold text-primary-100">
        Confirmar telefone
      </span>
    );
  }
  if (item.type === "no-pending-payment") {
    const label =
      item.voucherStatus === "redeemed" || item.voucherStatus === "used"
        ? "Utilizado"
        : item.voucherStatus === "expired"
          ? "Expirado"
          : "Sem pendência";
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-primary-400/20 px-2.5 py-1 text-xs font-semibold text-primary-100">
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2.5 py-1 text-xs font-semibold text-red-200">
      Indisponível
    </span>
  );
}

/** Displays all vouchers saved in this browser's httpOnly cookie. */
export default function DeviceSavedVouchers({
  vouchers,
  warning,
  onRefresh,
  onConfirm,
  onRemove,
}: {
  vouchers: SavedVoucherItem[];
  warning: string | null;
  onRefresh: () => Promise<unknown>;
  onConfirm: (
    result: RouterOutputs["voucher"]["reconcilePublicPaymentStatus"],
  ) => void;
  onRemove: (code: string) => Promise<void>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [confirmingCode, setConfirmingCode] = useState<string | null>(null);
  const [removingCode, setRemovingCode] = useState<string | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const alertMessage = actionError ?? warning;

  if (vouchers.length === 0) {
    return alertMessage ? (
      <p role="alert" className="text-center font-medium text-amber-200">
        {alertMessage}
      </p>
    ) : null;
  }

  async function handleRefresh() {
    setRefreshing(true);
    setActionError(null);
    try {
      await onRefresh();
    } catch (error) {
      setActionError(getVoucherLookupErrorMessage(error));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleRemove(code: string) {
    setRemovingCode(code);
    setActionError(null);
    try {
      await onRemove(code);
    } catch {
      setActionError("Não foi possível remover o voucher. Tente novamente.");
    } finally {
      setRemovingCode(null);
    }
  }

  return (
    <section
      aria-labelledby="device-vouchers-heading"
      className="grid w-full max-w-lg gap-3 rounded-xl bg-dark-blue p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Ticket className="h-5 w-5 text-primary-200" />
          <h2
            id="device-vouchers-heading"
            className="text-lg font-bold text-primary-100"
          >
            Salvos neste dispositivo ({vouchers.length})
          </h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={refreshing}
          onClick={handleRefresh}
          className="h-9 gap-1.5 rounded-lg text-primary-100 hover:bg-bg-blue/40 hover:text-primary-50"
        >
          <RefreshCcw
            className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
          />
          Atualizar
        </Button>
      </div>

      {alertMessage && (
        <p role="alert" className="text-sm font-medium text-amber-200">
          {alertMessage}
        </p>
      )}

      <div className="grid gap-3">
        {vouchers.map((item) => {
          const visitDate =
            "expiresAt" in item ? formatVisitDate(item.expiresAt) : null;
          const peopleCount = "peopleCount" in item ? item.peopleCount : 0;

          if (item.type === "phone-needed" && confirmingCode === item.code) {
            return (
              <div
                key={item.code}
                className="overflow-hidden rounded-xl border border-primary-400/20 bg-bg-blue/40"
              >
                <VoucherPhoneConfirmation
                  code={item.code}
                  onConfirmed={(result) => {
                    setConfirmingCode(null);
                    onConfirm(result);
                  }}
                  onBack={async () => {
                    setConfirmingCode(null);
                  }}
                />
              </div>
            );
          }

          return (
            <div
              key={item.code}
              className="grid gap-3 rounded-xl border border-primary-400/20 bg-bg-blue/40 p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="grid gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-2xl font-bold uppercase tracking-wider text-primary-50">
                      {item.code}
                    </span>
                    <StatusBadge item={item} />
                  </div>
                  {(visitDate ?? peopleCount > 0) && (
                    <div className="flex flex-wrap items-center gap-3 text-sm text-primary-100/80">
                      {visitDate && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" />
                          {visitDate}
                        </span>
                      )}
                      {peopleCount > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          {peopleCount}{" "}
                          {peopleCount === 1 ? "pessoa" : "pessoas"}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={removingCode === item.code}
                  aria-label={`Remover voucher ${item.code} deste dispositivo`}
                  title="Remover deste dispositivo"
                  onClick={() => handleRemove(item.code)}
                  className="h-8 w-8 shrink-0 text-primary-100/60 hover:bg-bg-blue/60 hover:text-red-300"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              {"syncWarning" in item && item.syncWarning && (
                <p role="alert" className="text-sm font-medium text-amber-200">
                  {item.syncWarning}
                </p>
              )}

              {item.type === "paid" && (
                <Button
                  asChild
                  className="h-12 w-full rounded-xl bg-positive-green text-base font-semibold hover:bg-positive-green/80"
                >
                  <a href={item.url} className="inline-flex items-center gap-2">
                    Visualizar voucher
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </Button>
              )}

              {item.type === "pending" && !item.syncWarning && (
                <Button
                  asChild
                  className="h-12 w-full rounded-xl bg-positive-green text-base font-semibold hover:bg-positive-green/80"
                >
                  <a href={item.url}>Finalizar pagamento</a>
                </Button>
              )}

              {item.type === "phone-needed" && (
                <Button
                  type="button"
                  onClick={() => setConfirmingCode(item.code)}
                  className="h-12 w-full rounded-xl bg-positive-green text-base font-semibold hover:bg-positive-green/80"
                >
                  Confirmar telefone
                </Button>
              )}

              {item.type === "no-pending-payment" && (
                <p className="text-sm text-primary-100/90">
                  {NO_PENDING_PAYMENT_MESSAGE}
                </p>
              )}

              {item.type === "unavailable" && (
                <p className="text-sm text-red-300">
                  {item.syncWarning ?? PAYMENT_UNAVAILABLE_MESSAGE}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
