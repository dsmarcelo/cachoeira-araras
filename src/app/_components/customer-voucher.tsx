import Link from "next/link";
import { Plus, Ticket } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { loadCustomerVoucher } from "@/server/load-customer-voucher";

import PaymentCard from "./payment-card";
import RefreshVoucherButton from "./refresh-voucher-button";
import VoucherCard from "./voucher-card";
import VoucherLoadError from "./voucher-load-error";

export default function CustomerVoucher({
  data,
}: {
  data: Awaited<ReturnType<typeof loadCustomerVoucher>>;
}) {
  if (!data)
    return (
      <div className="h-screen text-center text-3xl">
        Link inválido ou voucher não encontrado
      </div>
    );
  if (data.loadError) return <VoucherLoadError />;
  const { voucher, preference, syncWarning } = data;
  const confirmed = voucher.status !== "pending" && voucher.payment_id;
  return (
    <div className="flex w-full flex-col items-center overflow-hidden bg-bg-blue px-4 pb-24 pt-8">
      <h1 className="mb-8 text-center text-2xl font-bold text-primary-100">
        {confirmed
          ? "Pagamento confirmado"
          : "Aguardando confirmação do pagamento"}
      </h1>
      <div className="flex w-full max-w-lg flex-col items-center gap-8">
        {syncWarning && (
          <p role="alert" className="text-center text-primary-100">
            {syncWarning}
          </p>
        )}
        {preference && voucher.payment_id && (
          <PaymentCard data={preference} payment_id={voucher.payment_id} />
        )}
        <VoucherCard data={voucher} />
        {(!confirmed || syncWarning) && <RefreshVoucherButton />}
        <div className="flex w-full flex-col gap-3">
          <Button
            asChild
            variant="outline"
            className="h-12 w-full gap-2 rounded-xl border-primary-400/30 bg-dark-blue text-base text-primary-50 hover:bg-dark-blue/80 hover:text-primary-50"
          >
            <Link href="/voucher">
              <Ticket className="h-4 w-4" />
              Ver meus vouchers
            </Link>
          </Button>
          <Button
            asChild
            variant="ghost"
            className="h-11 w-full gap-2 rounded-xl text-base text-primary-100 hover:bg-dark-blue/40 hover:text-primary-50"
          >
            <Link href="/">
              <Plus className="h-4 w-4" />
              Comprar outro voucher
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
