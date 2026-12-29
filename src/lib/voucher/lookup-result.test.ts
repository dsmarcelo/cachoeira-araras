import assert from "node:assert/strict";
import test from "node:test";
import { getVoucherLookupOutcome } from "./lookup-result.ts";

const checkoutUrl = "https://example.com/checkout";

await test("offers payment only for a pending voucher", () => {
  assert.deepEqual(
    getVoucherLookupOutcome({ voucherStatus: "pending", successUrl: null, checkoutUrl }),
    { type: "pending", url: checkoutUrl },
  );
  for (const voucherStatus of ["valid", "redeemed", "expired"]) {
    assert.deepEqual(
      getVoucherLookupOutcome({ voucherStatus, successUrl: null, checkoutUrl }),
      { type: "no-pending-payment" },
      voucherStatus,
    );
  }
});

await test("opens a paid voucher", () => {
  assert.deepEqual(
    getVoucherLookupOutcome({ voucherStatus: "valid", successUrl: "/pagamento", checkoutUrl: null }),
    { type: "paid", url: "/pagamento" },
  );
});

await test("offers nothing when the payment link is unavailable", () => {
  assert.deepEqual(
    getVoucherLookupOutcome({ voucherStatus: "pending", successUrl: null, checkoutUrl: null }),
    { type: "unavailable" },
  );
});
