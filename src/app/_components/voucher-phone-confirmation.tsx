"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getVoucherLookupErrorMessage } from "@/hooks/use-vouchers";
import { voucherLookupSchema } from "@/lib/voucher/types";
import { api, type RouterOutputs } from "@/trpc/react";

import { addCookieVoucher } from "../lib";

const phoneSchema = voucherLookupSchema.pick({ phone: true });

/** Asks once for the purchase phone when the browser saved only the voucher code. */
export default function VoucherPhoneConfirmation({
  code,
  onConfirmed,
  onBack,
}: {
  code: string;
  onConfirmed: (
    result: RouterOutputs["voucher"]["reconcilePublicPaymentStatus"],
  ) => void;
  onBack: () => Promise<void>;
}) {
  const { client } = api.useUtils();
  const [lookupError, setLookupError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof phoneSchema>>({
    resolver: zodResolver(phoneSchema),
    defaultValues: { phone: "" },
  });

  async function onSubmit({ phone }: z.infer<typeof phoneSchema>) {
    setLookupError(null);
    try {
      const result = await client.voucher.reconcilePublicPaymentStatus.mutate({
        code,
        phone,
      });
      await addCookieVoucher(code, phone);
      onConfirmed(result);
    } catch (error) {
      setLookupError(getVoucherLookupErrorMessage(error));
    }
  }

  async function handleBack() {
    try {
      await onBack();
    } catch {
      setLookupError("Não foi possível voltar. Tente novamente.");
    }
  }

  const error = errors.phone?.message ?? lookupError;

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="grid gap-4 bg-dark-blue p-4 text-primary-50"
    >
      <p className="font-medium text-primary-100">
        Confirme o telefone usado na compra para continuar
      </p>
      <p className="text-center text-5xl font-bold">{code}</p>
      <div className="grid gap-2">
        <Label htmlFor="confirm-phone" className="text-base leading-none">
          Telefone usado na compra
        </Label>
        <Input
          className="h-12 rounded-xl bg-primary-50 text-bg-blue"
          id="confirm-phone"
          type="tel"
          autoComplete="tel"
          placeholder="(XX) 99999-9999"
          maxLength={20}
          aria-invalid={Boolean(error)}
          {...register("phone")}
        />
        {error && (
          <p role="alert" className="text-base font-medium text-red-400">
            {error}
          </p>
        )}
      </div>
      <Button
        type="submit"
        disabled={isSubmitting}
        className="h-14 w-full rounded-xl bg-positive-green text-xl hover:bg-positive-green/80"
      >
        {isSubmitting ? "Carregando..." : "Continuar"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        disabled={isSubmitting}
        onClick={handleBack}
        className="rounded-full text-light"
      >
        Voltar
      </Button>
    </form>
  );
}
