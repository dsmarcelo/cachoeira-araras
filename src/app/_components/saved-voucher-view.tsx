"use client";

import Link from "next/link";
import { Plus, Ticket } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { useSavedVoucher } from "@/hooks/use-saved-voucher";
import { NO_PENDING_PAYMENT_MESSAGE } from "@/lib/voucher/lookup-result";

import DeleteVoucherCookieBtn from "./delete-voucher-cookie-btn";
import VoucherCreatedCard from "./voucher-created-card";
import VoucherPhoneConfirmation from "./voucher-phone-confirmation";

type SavedVoucher = ReturnType<typeof useSavedVoucher>;

/** Takes the place of the purchase form while this browser remembers a voucher. */
export default function SavedVoucherView({
  voucher,
  saved,
  onBuyAnother,
}: {
  voucher: NonNullable<SavedVoucher["voucher"]>;
  saved: SavedVoucher;
  onBuyAnother?: () => void;
}) {
  if (voucher.type === "phone-needed") {
    return (
      <VoucherPhoneConfirmation
        code={voucher.code}
        onConfirmed={saved.confirm}
        onBack={() => saved.forgetOne(voucher.code)}
      />
    );
  }

  const totalSaved = saved.savedCount;

  return (
    <div className="grid gap-3">
      {saved.warning && (
        <p role="alert" className="px-4 pt-3 text-center text-primary-100">
          {saved.warning}
        </p>
      )}
      {voucher.type === "no-pending-payment" ? (
        <div className="flex flex-col gap-6 p-4">
          <DeleteVoucherCookieBtn code={voucher.code} label="Voltar" refresh />
          <h2 className="text-center text-7xl font-bold text-primary-50">
            {voucher.code}
          </h2>
          <p role="status" className="font-medium text-primary-100">
            {NO_PENDING_PAYMENT_MESSAGE}
          </p>
        </div>
      ) : (
        <VoucherCreatedCard voucher={voucher} refresh={saved.refresh} />
      )}

      <div className="flex flex-col gap-2 px-4 pb-4">
        <Button
          asChild
          variant="outline"
          className="h-12 w-full gap-2 rounded-xl border-primary-400/30 bg-bg-blue/40 text-base text-primary-50 hover:bg-bg-blue/60 hover:text-primary-50"
        >
          <Link href="/voucher">
            <Ticket className="h-4 w-4" />
            {totalSaved > 1
              ? `Ver todos os meus vouchers (${totalSaved})`
              : "Ver meus vouchers"}
          </Link>
        </Button>

        {onBuyAnother && (
          <Button
            type="button"
            variant="ghost"
            onClick={onBuyAnother}
            className="h-11 w-full gap-2 rounded-xl text-base text-primary-100 hover:bg-bg-blue/40 hover:text-primary-50"
          >
            <Plus className="h-4 w-4" />
            Comprar outro voucher
          </Button>
        )}
      </div>
    </div>
  );
}
