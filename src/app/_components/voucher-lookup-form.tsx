"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { HelpCircle, MapPin, Receipt, Search, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { addCookieVoucher } from "@/app/lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSavedVoucher } from "@/hooks/use-saved-voucher";
import { getVoucherLookupErrorMessage } from "@/hooks/use-vouchers";
import {
  NO_PENDING_PAYMENT_MESSAGE,
  PAYMENT_UNAVAILABLE_MESSAGE,
} from "@/lib/voucher/lookup-result";
import { voucherLookupSchema } from "@/lib/voucher/types";
import { api } from "@/trpc/react";

import DeviceSavedVouchers from "./device-saved-vouchers";

type LookupValues = z.infer<typeof voucherLookupSchema>;

/**
 * Customer voucher recovery hub:
 * 1. Vouchers already saved in this browser's httpOnly cookie.
 * 2. Direct lookup by 4-character code + phone.
 * 3. Guidance when the customer forgot the voucher code.
 */
export default function VoucherLookupForm() {
  const router = useRouter();
  const { client } = api.useUtils();
  const saved = useSavedVoucher({ all: true });

  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);

  const lookupForm = useForm<LookupValues>({
    resolver: zodResolver(voucherLookupSchema),
    defaultValues: { code: "", phone: "" },
  });

  async function onLookupSubmit(access: LookupValues) {
    setMessage(null);
    setNotice(null);
    setCheckoutUrl(null);
    try {
      const result =
        await client.voucher.reconcilePublicPaymentStatus.mutate(access);
      await addCookieVoucher(result.code, access.phone);
      saved.confirm(result);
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
    <main className="flex w-full flex-col items-center gap-6 bg-bg-blue px-4 pb-24 pt-8 text-primary-50">
      <div className="grid max-w-lg gap-2 text-center">
        <h1 className="text-2xl font-bold text-primary-100">Meus vouchers</h1>
        <p className="text-sm text-primary-100/80">
          Acesse os vouchers comprados neste dispositivo ou consulte pelo código
          e telefone.
        </p>
      </div>

      <DeviceSavedVouchers
        vouchers={saved.vouchers}
        warning={saved.warning}
        onRefresh={saved.refresh}
        onConfirm={saved.confirm}
        onRemove={saved.forgetOne}
      />

      <Tabs defaultValue="lookup" className="w-full max-w-lg">
        <TabsList className="grid h-12 w-full grid-cols-2 rounded-xl bg-dark-blue p-1 text-primary-100">
          <TabsTrigger
            value="lookup"
            className="h-10 gap-2 rounded-lg text-sm font-semibold data-[state=active]:bg-bg-blue data-[state=active]:text-primary-50"
          >
            <Search className="h-4 w-4" />
            Consultar código
          </TabsTrigger>
          <TabsTrigger
            value="help"
            className="h-10 gap-2 rounded-lg text-sm font-semibold data-[state=active]:bg-bg-blue data-[state=active]:text-primary-50"
          >
            <HelpCircle className="h-4 w-4" />
            Esqueci o código
          </TabsTrigger>
        </TabsList>

        <TabsContent value="lookup" className="mt-4">
          <form
            onSubmit={lookupForm.handleSubmit(onLookupSubmit)}
            className="grid w-full gap-4 rounded-xl bg-dark-blue p-4 [&_input]:h-12 [&_input]:rounded-xl [&_input]:bg-primary-50 [&_input]:text-bg-blue [&_label]:text-base [&_label]:leading-none"
          >
            <div className="grid gap-2">
              <Label htmlFor="lookup-code">Código do voucher</Label>
              <Input
                id="lookup-code"
                autoCapitalize="none"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Ex: a1b2"
                maxLength={4}
                aria-invalid={Boolean(lookupForm.formState.errors.code)}
                {...lookupForm.register("code")}
              />
              {lookupForm.formState.errors.code && (
                <p role="alert" className="text-base font-medium text-red-400">
                  {lookupForm.formState.errors.code.message}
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
                aria-invalid={Boolean(lookupForm.formState.errors.phone)}
                {...lookupForm.register("phone")}
              />
              {lookupForm.formState.errors.phone && (
                <p role="alert" className="text-base font-medium text-red-400">
                  {lookupForm.formState.errors.phone.message}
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
                  Pagamento ainda não confirmado. Finalize o pagamento para usar
                  o voucher.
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
              disabled={lookupForm.formState.isSubmitting}
              className="h-14 w-full rounded-xl text-xl"
            >
              {lookupForm.formState.isSubmitting
                ? "Consultando..."
                : "Consultar voucher"}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="help" className="mt-4">
          <div className="grid w-full gap-4 rounded-xl bg-dark-blue p-4">
            <div className="grid gap-1">
              <h2 className="text-lg font-bold text-primary-100">
                Não encontrou o código do seu voucher?
              </h2>
              <p className="text-sm text-primary-100/80">
                Não se preocupe — veja como localizar seu voucher:
              </p>
            </div>

            <ul className="grid gap-3 text-sm text-primary-100/90">
              <li className="flex items-start gap-3 rounded-xl border border-primary-400/20 bg-bg-blue/40 p-3">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-primary-200" />
                <div>
                  <p className="font-semibold text-primary-50">
                    Comprou neste mesmo celular?
                  </p>
                  <p className="text-primary-100/80">
                    Seus vouchers ficam salvos automaticamente na seção{" "}
                    <span className="font-medium text-primary-50">
                      Salvos neste dispositivo
                    </span>{" "}
                    no topo desta página.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 rounded-xl border border-primary-400/20 bg-bg-blue/40 p-3">
                <Receipt className="mt-0.5 h-5 w-5 shrink-0 text-primary-200" />
                <div>
                  <p className="font-semibold text-primary-50">
                    Confira o comprovante do Mercado Pago
                  </p>
                  <p className="text-primary-100/80">
                    O código de 4 caracteres aparece na descrição do pagamento
                    no app ou no e-mail de confirmação do Mercado Pago.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 rounded-xl border border-primary-400/20 bg-bg-blue/40 p-3">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary-200" />
                <div>
                  <p className="font-semibold text-primary-50">
                    Apresente seus dados na portaria
                  </p>
                  <p className="text-primary-100/80">
                    Caso não encontre o código, informe o{" "}
                    <span className="font-medium text-primary-50">
                      nome e o telefone usados na compra
                    </span>{" "}
                    na portaria do parque para nossa equipe localizar seu
                    voucher.
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </TabsContent>
      </Tabs>
    </main>
  );
}
