"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getVoucherLookupErrorMessage } from "@/hooks/use-vouchers";
import {
  NO_PENDING_PAYMENT_MESSAGE,
  PAYMENT_UNAVAILABLE_MESSAGE,
} from "@/lib/voucher/lookup-result";
import { voucherLookupSchema } from "@/lib/voucher/types";
import { api } from "@/trpc/react";

type LookupValues = z.infer<typeof voucherLookupSchema>;

/** Finds a voucher by its code and the purchase phone. */
export default function VoucherLookupForm() {
  const router = useRouter();
  const { client } = api.useUtils();
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LookupValues>({
    resolver: zodResolver(voucherLookupSchema),
    defaultValues: { code: "", phone: "" },
  });

  async function onSubmit(access: LookupValues) {
    setMessage(null);
    setNotice(null);
    setCheckoutUrl(null);
    try {
      const result =
        await client.voucher.reconcilePublicPaymentStatus.mutate(access);
      switch (result.type) {
        case "paid":
          router.push(result.url);
          return;
        case "pending":
          setMessage(result.syncWarning);
          // Do not offer checkout when payment verification failed, so a customer
          // who already paid is not sent to pay again.
          if (!result.syncWarning) setCheckoutUrl(result.url);
          return;
        case "no-pending-payment":
          setNotice(NO_PENDING_PAYMENT_MESSAGE);
          return;
        case "unavailable":
          setMessage(result.syncWarning ?? PAYMENT_UNAVAILABLE_MESSAGE);
      }
    } catch (error) {
      setMessage(getVoucherLookupErrorMessage(error));
    }
  }

  return (
    <main className="flex w-full flex-col items-center bg-bg-blue px-4 pb-24 pt-8 text-primary-50">
      <h1 className="mb-8 text-center text-2xl font-bold text-primary-100">
        Consultar voucher
      </h1>
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="grid w-full max-w-lg gap-4 rounded-xl bg-dark-blue p-4 [&_input]:h-12 [&_input]:rounded-xl [&_input]:bg-primary-50 [&_input]:text-bg-blue [&_label]:text-base [&_label]:leading-none"
      >
        <div className="grid gap-2">
          <Label htmlFor="lookup-code">Código do voucher</Label>
          <Input
            id="lookup-code"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={4}
            aria-invalid={Boolean(errors.code)}
            {...register("code")}
          />
          {errors.code && (
            <p role="alert" className="text-base font-medium text-red-400">
              {errors.code.message}
            </p>
          )}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="lookup-phone">Telefone usado na compra</Label>
          <Input
            id="lookup-phone"
            type="tel"
            autoComplete="tel"
            placeholder="(XX) 99999-9999"
            maxLength={20}
            aria-invalid={Boolean(errors.phone)}
            {...register("phone")}
          />
          {errors.phone && (
            <p role="alert" className="text-base font-medium text-red-400">
              {errors.phone.message}
            </p>
          )}
        </div>
        {message && (
          <p role="alert" className="text-base font-medium text-red-400">
            {message}
          </p>
        )}
        {notice && (
          <p role="status" className="font-medium text-primary-100">
            {notice}
          </p>
        )}
        {checkoutUrl && (
          <div className="grid gap-4">
            <p className="font-medium text-primary-100">
              Pagamento ainda não confirmado. Finalize o pagamento para usar o
              voucher.
            </p>
            <Button
              asChild
              className="h-14 w-full rounded-xl bg-positive-green text-xl hover:bg-positive-green/80"
            >
              <a href={checkoutUrl}>Finalizar pagamento</a>
            </Button>
          </div>
        )}
        <Button
          type="submit"
          disabled={isSubmitting}
          className="h-14 w-full rounded-xl text-xl"
        >
          {isSubmitting ? "Consultando..." : "Consultar voucher"}
        </Button>
      </form>
    </main>
  );
}
