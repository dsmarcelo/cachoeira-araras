import RefreshVoucherButton from "./refresh-voucher-button";

/**
 * Shown when we could not find out the voucher state. It must not claim that
 * the payment was approved, nor that the link is invalid.
 */
export default function VoucherLoadError({ onRetry }: { onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex w-full flex-col items-center gap-6 bg-bg-blue px-4 pb-24 pt-8 text-center text-primary-100"
    >
      <h1 className="text-2xl font-bold">
        Não foi possível carregar seu voucher agora
      </h1>
      <p className="max-w-lg">
        Se você já pagou, não pague novamente. Atualize a página em instantes.
      </p>
      <RefreshVoucherButton onRefresh={onRetry} />
    </div>
  );
}
