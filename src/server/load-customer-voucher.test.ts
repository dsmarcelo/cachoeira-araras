import assert from "node:assert/strict";
import test from "node:test";
import {
  removeRequestIdentifiers,
  sanitizeError,
} from "../lib/sentry/payment-privacy.ts";
import { createCustomerVoucherLoader } from "./load-customer-voucher-core.ts";
import { pendingVoucher } from "./voucher-payment-test-fixtures.ts";

const databaseError = new Error("synthetic database failure");

type LoaderDependencies = Parameters<typeof createCustomerVoucherLoader>[0];

function setup(overrides: Partial<LoaderDependencies> = {}) {
  const captured: Array<{ error: unknown; context: object }> = [];
  const scheduled: Array<() => Promise<void>> = [];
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
    captureLoadError: (error, context) => {
      captured.push({ error, context });
    },
    flushEvents: async () => undefined,
    runAfterResponse: (task) => {
      scheduled.push(task);
    },
    rethrowControlFlow: () => undefined,
    ...overrides,
  });
  return { load, captured, scheduled };
}

const failDatabase = async () => {
  throw databaseError;
};

await test("a failed lookup is captured without identifiers and returned as a load error", async () => {
  const { load, captured } = setup({
    findByCode: failDatabase,
    findByPreferenceId: failDatabase,
  });
  const expected = { loadError: true };
  assert.deepEqual(
    await load({ preferenceId: "preference-1" }, "123"),
    expected,
  );
  assert.deepEqual(await load({ preferenceId: "preference-1" }), expected);
  assert.deepEqual(await load({ code: "a1b2" }, "123"), expected);
  assert.deepEqual(captured, [
    {
      error: databaseError,
      context: { lookupType: "preference", paymentId: "123" },
    },
    { error: databaseError, context: { lookupType: "preference" } },
    { error: databaseError, context: { lookupType: "code", paymentId: "123" } },
  ]);
});

await test("a failed reread after payment sync shows no voucher", async () => {
  // syncVoucherPayment rejects when the voucher cannot be reread.
  const { load, captured } = setup({ syncPayment: failDatabase });
  assert.deepEqual(await load({ preferenceId: "preference-1" }, "123"), {
    loadError: true,
  });
  assert.equal(captured[0]?.error, databaseError);
});

await test("events are flushed only after the response", async () => {
  let flushes = 0;
  const { load, scheduled } = setup({
    findByPreferenceId: failDatabase,
    flushEvents: async () => {
      flushes += 1;
    },
  });
  await load({ preferenceId: "preference-1" });
  assert.equal(flushes, 0);
  await scheduled[0]?.();
  assert.equal(flushes, 1);
});

await test("capture, scheduling and flush failures do not break the page", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const fail = () => {
    throw new Error("synthetic reporting failure");
  };
  for (const overrides of [
    { captureLoadError: fail },
    { runAfterResponse: fail },
    { flushEvents: async () => fail() },
  ]) {
    const { load, scheduled } = setup({
      findByPreferenceId: failDatabase,
      ...overrides,
    });
    assert.deepEqual(await load({ preferenceId: "preference-1" }), {
      loadError: true,
    });
    for (const task of scheduled) await assert.doesNotReject(task());
  }
});

await test("a sanitized Prisma-style error keeps its name, code and frames but no query values", () => {
  const error = Object.assign(
    new Error(
      'Invalid `prisma.voucher.findFirst()` invocation:\n{ where: {\n preference_id: "preference-1",\n    at preference-1:1:1\n code: "a1b2" } }',
    ),
    {
      name: "PrismaClientKnownRequestError",
      code: "P2023",
      meta: { value: "preference-1" },
      cause: new Error("preference-1"),
    },
  );
  const sanitized = sanitizeError(error);
  assert.equal(sanitized.name, "PrismaClientKnownRequestError");
  assert.match(sanitized.message, /P2023/);
  assert.match(sanitized.stack ?? "", /\n\s+at .*load-customer-voucher\.test/);
  assert.deepEqual(Object.keys(sanitized), ["name"]);
  assert.equal(sanitized.cause, undefined);
  assert.doesNotMatch(
    `${sanitized.message}${sanitized.stack}`,
    /preference-1|a1b2/,
  );
});

await test("browser frames lose the page query", () => {
  const error = new Error("synthetic");
  error.stack =
    "render@https://example.test/pagamento?preference_id=preference-1:10:20";
  assert.equal(
    sanitizeError(error).stack,
    "Error: Details removed\nrender@https://example.test/pagamento:10:20",
  );
});

await test("identifiers attached by the SDK are removed from the event", () => {
  const event = removeRequestIdentifiers({
    type: undefined,
    transaction: "GET /pagamento?preference_id=preference-1",
    breadcrumbs: [{ message: "preference-1" }],
    request: {
      method: "GET",
      url: "https://example.test/pagamento?preference_id=preference-1",
      query_string: "preference_id=preference-1",
      cookies: { voucher: "a1b2" },
      data: "preference-1",
      headers: {
        "User-Agent": "synthetic-agent",
        referer: "https://example.test/voucher?code=a1b2",
      },
    },
  });
  assert.doesNotMatch(JSON.stringify(event), /preference-1|a1b2/);
  assert.equal(event.request?.url, "https://example.test/pagamento");
  assert.deepEqual(event.request?.headers, { "User-Agent": "synthetic-agent" });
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

await test("a code link that cannot be verified looks like an unknown code", async () => {
  const { load, captured } = setup({
    syncPayment: async (voucher) => ({
      voucher,
      payment: null,
      syncError: "unavailable",
    }),
  });
  assert.equal(await load({ code: "a1b2" }, "999"), null);
  assert.equal(captured.length, 0);
  const stored = await load({ code: "a1b2" }, "123");
  assert.ok(stored && !stored.loadError);
  assert.ok(stored.syncWarning);
});
