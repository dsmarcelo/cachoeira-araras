"use client";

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
}: {
  voucher: NonNullable<SavedVoucher["voucher"]>;
  saved: SavedVoucher;
}) {
  if (voucher.type === "phone-needed") {
    return (
      <VoucherPhoneConfirmation
        code={voucher.code}
        onConfirmed={saved.confirm}
        onBack={saved.forget}
      />
    );
  }

  return (
    <div>
      {saved.warning && (
        <p role="alert" className="text-center text-primary-100">
          {saved.warning}
        </p>
      )}
      {voucher.type === "no-pending-payment" ? (
        <div className="flex flex-col gap-6 p-4">
          <DeleteVoucherCookieBtn label="Voltar" refresh />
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
    </div>
  );
}
