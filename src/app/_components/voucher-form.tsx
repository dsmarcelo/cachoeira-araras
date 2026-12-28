"use client";
import { api } from "@/trpc/react";
import {
  getVoucherLookupErrorCode,
  getVoucherLookupErrorMessage,
  useVoucherPaymentRecovery,
} from "@/hooks/use-vouchers";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "next/navigation";
import type { SavedVoucher } from "@/lib/voucher/saved-voucher";
import { voucherFormSchema } from "@/lib/voucher/types";
import { cn, formatPhone } from "@/lib/utils";
import { useToast } from "@/components/ui/use-toast";
import {
  addCookieVoucher,
  deleteCookieVoucher,
  getCookieVoucher,
} from "../lib";
import VoucherCreatedCard from "./voucher-created-card";
import VoucherPhoneConfirmation from "./voucher-phone-confirmation";
import { CalendarIcon, ChevronRight, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { getBrazilianDate } from "@/lib/utils/date";
import NumberInput from "./input/number-input";

export default function VoucherForm({
  testMode = false,
}: {
  testMode?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [voucher, setVoucher] = useState<SavedVoucher | null>(null);
  // Code of a voucher bought on this page, which stays on screen if a refresh fails.
  const createdCodeRef = useRef<string | null>(null);
  const [init_point, setInitPoint] = useState("");
  const [payment_sucess_url, setPaymentSuccessUrl] = useState("");
  const [referrerURL, setReferrerURL] = useState<string | null>(null);

  const { refreshPayment } = useVoucherPaymentRecovery();
  const [paymentStatusError, setPaymentStatusError] = useState<string | null>(null);

  // Get all settings from database using a single query
  const settingsQuery = api.settings.getAll.useQuery();

  // Destructure settings with defaults
  const {
    "disabled.days": disabledDays = [],
    "max.intended.days": maxIntendedDays = 60,
    "form.message": formMessage = "",
    "voucher.price": voucherPrice = 50,
    "voucher.max.quantity.adults": maxAdults = 20,
    "enable.voucher.buy": enableVoucherBuy = true,
  } = settingsQuery.data ?? {};

  const forgetVoucher = useCallback(async () => {
    await deleteCookieVoucher();
    setVoucher(null);
    setInitPoint("");
    setPaymentSuccessUrl("");
  }, []);

  const checkPaymentStatus = useCallback(
    async (code: string, phone: string) => {
      setPaymentStatusError(null);
      try {
        const reconciliation = await refreshPayment({ code, phone });
        if (reconciliation.syncWarning) setPaymentStatusError(reconciliation.syncWarning);
        if (reconciliation.status === "paid" && reconciliation.successUrl) {
          setPaymentSuccessUrl(reconciliation.successUrl);
          return;
        }
        if (!reconciliation.exists) return await forgetVoucher();
        if (reconciliation.checkoutUrl) setInitPoint(reconciliation.checkoutUrl);
      } catch (error) {
        // The saved voucher no longer exists, so stop asking for it.
        if (
          getVoucherLookupErrorCode(error) === "NOT_FOUND" &&
          createdCodeRef.current !== code
        ) {
          return await forgetVoucher();
        }
        throw error;
      }
    },
    [refreshPayment, forgetVoucher],
  );

  useEffect(() => {
    setReferrerURL(document.referrer || null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function refreshPayment() {
      try {
        if (!voucher) {
          // Setting it runs this effect again, which checks the payment.
          const saved = await getCookieVoucher();
          if (!cancelled && saved) setVoucher(saved);
          return;
        }
        if (voucher.phone !== null) await checkPaymentStatus(voucher.code, voucher.phone);
      } catch (error) {
        if (!cancelled) setPaymentStatusError(getVoucherLookupErrorMessage(error));
      }
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") void refreshPayment();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    void refreshPayment();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [voucher, checkPaymentStatus]);

  type FormSchema = z.infer<typeof voucherFormSchema>;
  const startCheckout = api.voucher.startCheckout.useMutation();

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormSchema>({
    resolver: zodResolver(voucherFormSchema),
    defaultValues: {
      name: testMode ? "--TESTE--" : "",
      phone: "",
      adults: 0,
      elderly: 0,
      adults_pool: 0,
      elderly_pool: 0,
    },
  });

  const formValues = useWatch({ control });
  const totalPrice = testMode
    ? 0.01
    : (formValues.adults ?? 0) * voucherPrice;

  function normalizePhone(value: string) {
    return value.replace(/\D/g, "");
  }

  function redirectToPayment() {
    router.push(init_point);
  }

  async function onSubmit(data: FormSchema) {
    // Guard against disabled feature flags
    if (!enableVoucherBuy && (data.adults > 0 || data.elderly > 0)) {
      return toast({
        title: "Indisponível",
        description: "Compra de voucher normal está desativada",
      });
    }
    if (data.adults === 0) {
      return toast({
        title: "Erro",
        description: "Verifique a quantidade de pessoas",
      });
    }
    try {
      setIsLoading(true);
      const checkout = await startCheckout.mutateAsync({
        name: data.name,
        phone: data.phone,
        adults: data.adults,
        elderly: 0,
        adults_pool: 0,
        elderly_pool: 0,
        intendedDate: data.intendedDate,
        testMode,
        referrerUrl: referrerURL,
      });
      createdCodeRef.current = checkout.code;
      setVoucher({ code: checkout.code, phone: data.phone });
      await addCookieVoucher(checkout.code, data.phone);
      setInitPoint(checkout.initPoint);
      setIsLoading(false);
    } catch (error) {
      console.error(error);
      setIsLoading(false);
      return toast({
        title: "Erro",
        description:
          error instanceof Error
            ? error.message
            : "Erro ao criar voucher. Tente novamente.",
      });
    }
  }

  if (voucher?.phone === null) {
    return (
      <VoucherPhoneConfirmation
        code={voucher.code}
        onConfirmed={(phone) => setVoucher({ code: voucher.code, phone })}
        onBack={forgetVoucher}
      />
    );
  }

  if (voucher && (init_point || payment_sucess_url)) {
    return (
      <div>
        {paymentStatusError && <p role="alert" className="text-center text-primary-100">{paymentStatusError}</p>}
        <VoucherCreatedCard
          code={voucher.code}
          phone={voucher.phone}
          init_point={init_point}
          redirectToPayment={redirectToPayment}
          onClear={() => setVoucher(null)}
          payment_success_url={payment_sucess_url}
        />
      </div>
    );
  }

  // The public form now exposes only the standard voucher purchase option.
  if (!enableVoucherBuy) {
    return (
      <div className="mx-auto w-full bg-dark-blue">
        <div className="border-none bg-dark-blue p-4 text-primary-50">
          <div className="flex flex-col items-center justify-center gap-4 py-12">
            <p className="text-center text-lg font-bold text-orange-100">
              Compra de voucher temporariamente indisponível pelo site
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full bg-dark-blue">
      <div className="border-none bg-dark-blue p-4 text-primary-50">
        {paymentStatusError && <p role="alert" className="text-center text-primary-100">{paymentStatusError}</p>}
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="grid gap-4 [&_input]:h-12 [&_input]:bg-primary-50 [&_label]:text-base [&_label]:leading-none"
        >
          {formMessage && (
            <div className="flex flex-col gap-2 rounded-xl bg-orange-600 p-2">
              <h3 className="text-center text-sm font-bold uppercase text-white">
                {formMessage}
              </h3>
            </div>
          )}
          <h3 className="text-center text-sm font-medium uppercase leading-none text-primary-100">
            Entrada permitida entre 08h e 17h
          </h3>
          <div className="grid gap-2">
            <Label htmlFor="name">Nome</Label>
            <Input
              className="rounded-xl text-bg-blue"
              id="name"
              placeholder="Seu nome completo"
              maxLength={40}
              {...register("name", { required: "Nome é obrigatório" })}
            />
            {errors.name && (
              <p className="text-base font-medium text-red-400">
                {errors.name?.message}
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="phone">Telefone</Label>
            <Controller
              name="phone"
              control={control}
              render={({ field }) => (
                <Input
                  {...field}
                  className="rounded-xl text-bg-blue"
                  id="phone"
                  type="tel"
                  placeholder="(XX) 99999-9999"
                  maxLength={15}
                  value={formatPhone(field.value)}
                  onChange={(e) =>
                    field.onChange(normalizePhone(e.target.value))
                  }
                />
              )}
            />
            {errors.phone && (
              <p className="text-base font-medium text-red-400">
                {errors.phone?.message}
              </p>
            )}
          </div>

          <div className="pt-4">
            <p className="text-center text-sm font-bold text-primary-100">
              Selecione a quantidade de pessoas
            </p>

            <div className="flex flex-col divide-y divide-primary-100">
              {enableVoucherBuy && (
                <>
                  <div className="flex items-center justify-between gap-2 py-4">
                    <Label className="">
                      <p className="text-base font-bold">Voucher</p>
                      <p className="text-sm">Day Use</p>
                      <p className="text-sm">
                        R$ {voucherPrice.toFixed(2).replace(".", ",")}
                      </p>
                    </Label>
                    <div className="w-fit">
                      <Controller
                        name="adults"
                        control={control}
                        render={({ field }) => (
                          <NumberInput
                            id="adults"
                            minValue={0}
                            maxValue={maxAdults}
                            selectedValue={field.value}
                            onChange={field.onChange}
                          />
                        )}
                      />
                    </div>
                    {errors.adults && (
                      <p className="text-base font-medium text-red-400">
                        {errors.adults?.message}
                      </p>
                    )}
                  </div>

                </>
              )}
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="date" className="flex items-center gap-2">
              <CalendarIcon className="h-4 w-4 text-primary-50" />
              Selecione a data que pretende ir
            </Label>
            <Popover>
              <Controller
                name="intendedDate"
                control={control}
                render={({ field }) => (
                  <div>
                    <PopoverTrigger asChild>
                      <Button
                        variant={"outline"}
                        className={cn(
                          "h-12 w-full justify-start rounded-xl bg-primary-50 text-left font-normal text-dark",
                          !field.value && "text-muted-foreground",
                        )}
                      >
                        {field.value ? (
                          format(field.value, "PPP", { locale: ptBR })
                        ) : (
                          <span className="text-dark">Selecione uma data</span>
                        )}
                        <CalendarIcon className="ml-auto h-4 w-4 text-dark opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-auto rounded-2xl p-0 shadow-lg"
                      align="center"
                    >
                      <Calendar
                        className=""
                        mode="single"
                        selected={field.value}
                        onSelect={field.onChange}
                        disabled={(date) => {
                          const today = getBrazilianDate();
                          const yesterday = getBrazilianDate(new Date(today));
                          yesterday.setDate(today.getDate() - 1);

                          const maxDate = getBrazilianDate(new Date(today));
                          maxDate.setDate(today.getDate() + maxIntendedDays);

                          // Check if date is in the past or beyond max date
                          if (date < yesterday || date > maxDate) {
                            return true;
                          }

                          // Check if date is in the disabled days list
                          const dateStr = date.toISOString().slice(0, 10); // Format as YYYY-MM-DD
                          return disabledDays.includes(dateStr);
                        }}
                        initialFocus
                      />
                    </PopoverContent>
                  </div>
                )}
              />
            </Popover>
            {errors.intendedDate && (
              <p className="text-base font-medium text-red-400">
                {errors.intendedDate?.message}
              </p>
            )}
          </div>

          <h1 className="font-bold">{`Valor: R$${totalPrice.toFixed(2).replace(".", ",")}`}</h1>

          <Button
            disabled={isSubmitting}
            type="submit"
            className="h-16 w-full rounded-xl bg-positive-green px-6 text-xl hover:bg-positive-green/80"
          >
            {isLoading ? (
              <div className="flex flex-row items-center justify-center">
                <Loader2 className="mr-2 animate-spin" />
                <p>Carregando...</p>
              </div>
            ) : (
              <div className="flex w-full flex-row items-center justify-between">
                <p>Continuar</p>
                <ChevronRight className="h-6 w-6" />
              </div>
            )}
          </Button>
        </form>
        {startCheckout.isError && (
          <div className="my-4 flex flex-col justify-center space-y-2 text-lg font-medium text-red-500">
            <p>Erro ao criar o voucher, tente novamente!</p>
            <Button onClick={() => location.reload()} className="h-20">
              Recarregar página
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
