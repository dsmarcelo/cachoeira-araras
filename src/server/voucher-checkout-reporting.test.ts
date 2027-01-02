import assert from "node:assert/strict";
import test from "node:test";

import { getTRPCErrorFromUnknown, TRPCError } from "@trpc/server";

import type { SettingValueMap } from "../lib/settings";
import {
  createVoucherPurchaseIntake,
  withCheckoutFailureReporting,
} from "./voucher-purchase-intake-core.ts";

const intendedDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
const intendedDay = intendedDate.toLocaleDateString("en-CA", {
  timeZone: "America/Sao_Paulo",
});

const settings: SettingValueMap = {
  "voucher.price": 50,
  "voucher.pool.price": 70,
  "voucher.max.quantity.adults": 20,
  "voucher.max.quantity.elderly": 20,
  "voucher.max.quantity.adults.pool": 20,
  "voucher.max.quantity.elderly.pool": 20,
  "top.message": "",
  "form.message": "",
  "max.intended.days": 60,
  "disabled.days": [],
  "enable.voucher.buy": true,
  "enable.voucher.pool.buy": true,
  "enable.voucher.half-price.buy": true,
  "enable.voucher.half-price.pool.buy": true,
};

/** Runs a checkout that must fail, returning what the caller and the report received. */
async function failCheckout({
  overrides = {},
  preferenceError,
}: {
  overrides?: Partial<SettingValueMap>;
  preferenceError?: Error;
}) {
  const reported: unknown[] = [];
  const intake = createVoucherPurchaseIntake({
    createCheckoutPreference: async () => {
      if (preferenceError) throw preferenceError;
      assert.fail("must not create a preference");
    },
    createPendingVoucher: async () => assert.fail("must not create a voucher"),
    createReferrerAttribution: async () => ({}),
    findVoucherByCode: async () => null,
    generateCode: () => "a1b2",
    getSettings: async () => ({ ...settings, ...overrides }),
    isUniqueConstraintError: () => false,
  });

  try {
    await withCheckoutFailureReporting(
      () =>
        intake({
          name: "Maria Silva",
          phone: "11999999999",
          adults: 1,
          elderly: 0,
          adults_pool: 0,
          elderly_pool: 0,
          intendedDate,
        }),
      (error) => reported.push(error),
    );
  } catch (thrown) {
    return { reported, thrown };
  }
  assert.fail("checkout must fail");
}

await test("rejects a disabled date with the customer message and no report", async () => {
  const { reported, thrown } = await failCheckout({
    overrides: { "disabled.days": [intendedDay] },
  });

  assert.ok(thrown instanceof TRPCError);
  // tRPC must send it as is, not wrap it as an internal error.
  assert.equal(getTRPCErrorFromUnknown(thrown), thrown);
  assert.equal(thrown.code, "BAD_REQUEST");
  assert.equal(thrown.message, "Data de visita indisponível.");
  assert.deepEqual(reported, []);
});

await test("still reports other validation rejections", async () => {
  const { reported, thrown } = await failCheckout({
    overrides: { "max.intended.days": 0 },
  });

  assert.ok(thrown instanceof TRPCError);
  assert.equal(thrown.message, "Data de visita além do limite permitido.");
  assert.deepEqual(reported, [thrown]);
});

await test("still reports unexpected checkout failures, even with the same message", async () => {
  const preferenceError = new Error("Data de visita indisponível.");
  const { reported, thrown } = await failCheckout({ preferenceError });

  assert.equal(thrown, preferenceError);
  assert.equal(reported.length, 1);
  assert.equal(reported[0], preferenceError);
});
