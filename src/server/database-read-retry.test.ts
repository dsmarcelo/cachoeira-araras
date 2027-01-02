import assert from "node:assert/strict";
import test from "node:test";

import { Prisma } from "@prisma/client";

import { retryDatabaseRead } from "./database-read-retry.ts";
import { processMercadoPagoPaymentWebhook } from "./mercadopago-webhook.ts";
import { confirmVoucherPayment } from "./voucher-payment-confirmation.ts";
import { pendingVoucher } from "./voucher-payment-test-fixtures.ts";

// Same shape as the production error: the code is missing, only the message is set.
const unreachable = () =>
  new Prisma.PrismaClientInitializationError(
    "\nInvalid `prisma.voucher.findFirst()` invocation:\n\n\nCan't reach database server at `db.example.com:5432`",
    "5.17.0",
  );

const knownError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("failed", {
    code,
    clientVersion: "5.17.0",
  });

/** Webhook flow over an in-memory voucher. Each queued error fails one database call. */
function createWebhook({
  readErrors = [],
  updateError,
}: {
  readErrors?: Array<Error | null>;
  updateError?: Error;
}) {
  let voucher = pendingVoucher({ payment_id: null });
  const calls = { payment: 0, reads: 0, updates: 0, conversions: 0 };
  const waits: number[] = [];

  const deliver = () =>
    processMercadoPagoPaymentWebhook({
      dataId: "123",
      type: "payment",
      getPayment: async () => {
        calls.payment += 1;
        return { external_reference: voucher.code, status: "approved" };
      },
      processVoucherPayment: (input) =>
        confirmVoucherPayment(input, {
          findVoucher: () =>
            retryDatabaseRead(
              async () => {
                calls.reads += 1;
                const error = readErrors.shift();
                if (error) throw error;
                return voucher;
              },
              async (ms) => waits.push(ms),
            ),
          updateMany: async () => {
            calls.updates += 1;
            if (updateError) throw updateError;
            voucher = {
              ...voucher,
              payment_id: "123",
              status: "valid",
              valid: true,
            };
            return { count: 1 };
          },
        }),
      sendConversionEvents: async () => {
        calls.conversions += 1;
      },
    });

  return { calls, deliver, waits };
}

await test("recovers from a transient lookup failure and ignores repeat delivery", async () => {
  const { calls, deliver, waits } = createWebhook({
    readErrors: [unreachable(), unreachable()],
  });

  assert.equal((await deliver()).body.outcome, "updated");
  assert.deepEqual(waits, [250, 500]);
  assert.deepEqual(calls, { payment: 1, reads: 4, updates: 1, conversions: 1 });

  assert.equal((await deliver()).body.outcome, "already_processed");
  assert.equal(calls.updates, 1);
  assert.equal(calls.conversions, 1);
});

await test("retrying the read after the update does not replay the update", async () => {
  const { calls, deliver } = createWebhook({
    readErrors: [null, unreachable()],
  });

  assert.equal((await deliver()).body.outcome, "updated");
  assert.deepEqual(calls, { payment: 1, reads: 3, updates: 1, conversions: 1 });
});

await test("rejects when the database stays unreachable, and a later delivery confirms once", async () => {
  const error = unreachable();
  const { calls, deliver } = createWebhook({
    readErrors: [unreachable(), unreachable(), error],
  });

  await assert.rejects(deliver(), (thrown) => thrown === error);
  assert.deepEqual(calls, { payment: 1, reads: 3, updates: 0, conversions: 0 });

  assert.equal((await deliver()).body.outcome, "updated");
  assert.equal(calls.updates, 1);
  assert.equal(calls.conversions, 1);
});

await test("never retries the update", async () => {
  const error = knownError("P1017");
  const { calls, deliver, waits } = createWebhook({ updateError: error });

  await assert.rejects(deliver(), (thrown) => thrown === error);
  assert.deepEqual(waits, []);
  assert.deepEqual(calls, { payment: 1, reads: 1, updates: 1, conversions: 0 });
});

await test("retries known connectivity codes only", async () => {
  for (const [error, expectedReads] of [
    [knownError("P1001"), 2],
    [knownError("P2022"), 1],
    [
      new Prisma.PrismaClientInitializationError(
        "Authentication failed against database server",
        "5.17.0",
      ),
      1,
    ],
    [new Error("Can't reach database server"), 1],
  ] as const) {
    let reads = 0;
    const result = retryDatabaseRead(
      async () => {
        reads += 1;
        if (reads === 1) throw error;
        return "ok";
      },
      async () => undefined,
    );

    if (expectedReads === 1) {
      await assert.rejects(result, (thrown) => thrown === error);
    } else {
      assert.equal(await result, "ok");
    }
    assert.equal(reads, expectedReads);
  }
});
