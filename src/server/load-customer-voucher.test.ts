import assert from "node:assert/strict";
import test from "node:test";
import { createCustomerVoucherLoader } from "./load-customer-voucher-core.ts";
import { syncAndReloadVoucher } from "./voucher-payment-sync-core.ts";
import { pendingVoucher } from "./voucher-payment-test-fixtures.ts";

const databaseError = new Error("synthetic database failure");

type LoaderDependencies = Parameters<typeof createCustomerVoucherLoader>[0];

function setup(overrides: Partial<LoaderDependencies> = {}) {
  const captured: Array<{ error: unknown; context: Record<string, string> }> =
    [];
  const load = createCustomerVoucherLoader({
    findByCode: async () => pendingVoucher(),
    findByPreferenceId: async () => pendingVoucher(),
    getPreference: async () => null,
    syncPayment: async (voucher) => ({
      voucher,
      payment: null,
      syncError: null,
    }),
    onPreferenceError: () => undefined,
    onLoadError: async (error, context) => {
      captured.push({ error, context });
    },
    rethrowControlFlow: () => undefined,
    ...overrides,
  });
  return { load, captured };
}

const failDatabase = async () => {
  throw databaseError;
};

await test("a failed lookup is captured and returned as a load error", async () => {
  const { load, captured } = setup({
    findByCode: failDatabase,
    findByPreferenceId: failDatabase,
  });
  assert.deepEqual(await load({ preferenceId: "preference-1" }, "123"), {
    loadError: true,
  });
  assert.deepEqual(await load({ preferenceId: "preference-1" }), {
    loadError: true,
  });
  assert.deepEqual(await load({ code: "a1b2" }, "123"), { loadError: true });
  assert.deepEqual(captured, [
    {
      error: databaseError,
      context: { preferenceId: "preference-1", paymentId: "123" },
    },
    { error: databaseError, context: { preferenceId: "preference-1" } },
    {
      error: databaseError,
      context: { voucherCode: "a1b2", paymentId: "123" },
    },
  ]);
});

await test("an unexpected sync failure is captured and returned as a load error", async () => {
  const { load, captured } = setup({ syncPayment: failDatabase });
  assert.deepEqual(await load({ preferenceId: "preference-1" }, "123"), {
    loadError: true,
  });
  assert.equal(captured[0]?.error, databaseError);
});

await test("framework control-flow errors are not swallowed or captured", async () => {
  const redirectError = new Error("NEXT_REDIRECT");
  const { load, captured } = setup({
    findByPreferenceId: async () => {
      throw redirectError;
    },
    rethrowControlFlow: (error) => {
      if (error === redirectError) throw redirectError;
    },
  });
  await assert.rejects(load({ preferenceId: "preference-1" }), redirectError);
  assert.equal(captured.length, 0);
});

await test("invalid, missing and deleted vouchers still return null", async () => {
  const cases: Array<Partial<LoaderDependencies>> = [
    { findByPreferenceId: async () => null },
    {
      findByPreferenceId: async () =>
        pendingVoucher({ deletedAt: new Date() }),
    },
    {
      syncPayment: async (voucher) => ({
        voucher,
        payment: null,
        syncError: "invalid_payment",
      }),
    },
  ];
  for (const overrides of cases) {
    const { load, captured } = setup(overrides);
    assert.equal(await load({ preferenceId: "preference-1" }, "123"), null);
    assert.equal(captured.length, 0);
  }
  assert.equal(await setup().load({ code: "a1b2" }), null);
});

await test("a code link that cannot be verified exposes no voucher details", async () => {
  const { load } = setup({
    syncPayment: async (voucher) => ({
      voucher,
      payment: null,
      syncError: "unavailable",
    }),
  });
  assert.deepEqual(await load({ code: "a1b2" }, "999"), { loadError: true });
  const stored = await load({ code: "a1b2" }, "123");
  assert.ok(stored && !stored.loadError);
  assert.ok(stored.syncWarning);
});

await test("a failed reread keeps the synced status and flags it as unavailable", async () => {
  for (const status of ["valid", "pending"]) {
    const errors: unknown[] = [];
    const result = await syncAndReloadVoucher(pendingVoucher(), {
      sync: async (voucher) => ({
        voucher: { ...voucher, status },
        payment: null,
        syncError: null,
      }),
      reload: failDatabase,
      onError: (error, code) => errors.push(error, code),
    });
    assert.equal(result.voucher.status, status);
    assert.equal(result.syncError, "unavailable");
    assert.deepEqual(errors, [databaseError, "a1b2"]);
  }
});

await test("a failed reread does not turn an invalid payment into a visible voucher", async () => {
  const { load } = setup({
    syncPayment: (voucher) =>
      syncAndReloadVoucher(voucher, {
        sync: async () => ({
          voucher,
          payment: null,
          syncError: "invalid_payment",
        }),
        reload: failDatabase,
        onError: () => undefined,
      }),
  });
  assert.equal(await load({ preferenceId: "preference-1" }, "999"), null);
});
