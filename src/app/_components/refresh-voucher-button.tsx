"use client";

import { Button } from "@/components/ui/button";

/** Reloads the page unless the caller provides its own way to refetch. */
export default function RefreshVoucherButton({
  onRefresh,
}: {
  onRefresh?: () => void;
}) {
  return (
    <Button
      variant="outline"
      onClick={() => (onRefresh ? onRefresh() : window.location.reload())}
    >
      Atualizar pagamento
    </Button>
  );
}
