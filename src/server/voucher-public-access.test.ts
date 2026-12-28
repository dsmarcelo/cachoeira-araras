import assert from "node:assert/strict";
import test from "node:test";
import type { Voucher } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { pendingVoucher } from "./voucher-payment-test-fixtures.ts";
import {
  createAttemptLimiter,
  createVoucherPublicAccess,
  getClientIp,
  normalizeBrazilianPhone,
  phonesMatch,
} from "./voucher-public-access.ts";

const phone = "11999999999";
const clientIp = "192.0.2.1";
const notFound = {
  code: "NOT_FOUND",
  message: "Código ou telefone não encontrado.",
};
const tooMany = {
  code: "TOO_MANY_REQUESTS",
  message: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
};

function setup(voucher: Voucher | null, synced: Partial<Voucher> = {}) {
  const calls = { sync: 0 };
  const access = createVoucherPublicAccess({
    limiter: createAttemptLimiter(),
    findVoucher: async (code) => (voucher?.code === code ? voucher : null),
    syncPayment: async (match) => {
      calls.sync += 1;
      return { voucher: { ...match, ...synced }, syncError: null };
    },
    formatSuccessUrl: (preferenceId, paymentId) =>
      `/pago/${preferenceId}/${paymentId}`,
  });
  return { access, calls };
}

await test("normalizes phones with and without the country code", () => {
  for (const [input, expected] of [
    ["(11) 99999-9999", "11999999999"],
    ["1133334444", "1133334444"],
    ["+55 11 99999-9999", "11999999999"],
    ["551133334444", "1133334444"],
    ["011 99999-9999", "11999999999"],
    ["01133334444", "1133334444"],
    // 55 is also an area code, so it stays when the length is already local.
    ["55999999999", "55999999999"],
    ["5533334444", "5533334444"],
  ] as const) {
    assert.equal(normalizeBrazilianPhone(input), expected, input);
  }
});

await test("rejects phones with an invalid length or country code", () => {
  for (const input of ["", "abc", "119999999", "0011999999999", "4411999999999", "55119999999990"]) {
    assert.equal(normalizeBrazilianPhone(input), null, input);
  }
});

await test("matches the same phone in any format and never an invalid one", () => {
  assert.equal(phonesMatch(phone, "+55 (11) 99999-9999"), true);
  assert.equal(phonesMatch(phone, "11999999998"), false);
  assert.equal(phonesMatch(phone, "1199999999"), false);
  assert.equal(phonesMatch("", ""), false);
  assert.equal(phonesMatch("123", "123"), false);
  assert.equal(phonesMatch(phone, "123"), false);
  assert.equal(phonesMatch("123", phone), false);
  assert.equal(phonesMatch(phone, "011 99999-9999"), true);
});

await test("matches identical unusual phones only with at least 10 digits", () => {
  assert.equal(phonesMatch("119999999991234", "11 99999-9999 1234"), true);
  assert.equal(phonesMatch("119999999991234", "119999999991235"), false);
  assert.equal(phonesMatch("119999999991234", phone), false);
  assert.equal(phonesMatch("119999999", "119999999"), false);
  assert.equal(phonesMatch("sem telefone", "sem telefone"), false);
});

await test("reads the client IP and groups requests without one", () => {
  assert.equal(getClientIp(new Headers({ "x-forwarded-for": "192.0.2.1, 10.0.0.1" })), "192.0.2.1");
  assert.equal(getClientIp(new Headers({ "x-real-ip": "192.0.2.2" })), "192.0.2.2");
  assert.equal(getClientIp(new Headers()), "unknown");
});

await test("blocks a client after 10 failures until the 15-minute window ends", () => {
  let time = 0;
  const limiter = createAttemptLimiter({ now: () => time });
  for (let i = 0; i < 10; i += 1) assert.ok(limiter.reserve("a"));
  assert.equal(limiter.reserve("a"), null);
  assert.ok(limiter.reserve("b"), "other clients are not affected");

  time = 15 * 60 * 1000 - 1;
  assert.equal(limiter.reserve("a"), null);
  time += 1;
  assert.ok(limiter.reserve("a"));
});

await test("keeps a bounded number of clients and drops the oldest", () => {
  const limiter = createAttemptLimiter({ limit: 1, maxClients: 2 });
  for (const client of ["a", "b", "c"]) assert.ok(limiter.reserve(client));
  assert.equal(limiter.size, 2);
  assert.equal(limiter.reserve("c"), null);
  assert.ok(limiter.reserve("a"), "the oldest client was dropped");
});

await test("gives every no-match case the same response without a payment lookup", async () => {
  const cases = {
    "missing code": [null, phone],
    "deleted voucher": [pendingVoucher({ deletedAt: new Date() }), phone],
    "malformed stored phone": [pendingVoucher({ phone: "123" }), "123"],
    "wrong phone": [pendingVoucher(), "11988888888"],
  } satisfies Record<string, [Voucher | null, string]>;

  for (const [name, [voucher, typedPhone]] of Object.entries(cases)) {
    const { access, calls } = setup(voucher);
    const input = { code: "a1b2", phone: typedPhone, clientIp };
    assert.equal(await access.getStatus(input), null, name);
    await assert.rejects(access.reconcilePayment(input), (error) => {
      assert.ok(error instanceof TRPCError);
      assert.deepEqual({ code: error.code, message: error.message }, notFound, name);
      return true;
    });
    assert.equal(calls.sync, 0, name);
  }
});

await test("returns pending and paid vouchers when code and phone match", async () => {
  const input = { code: "a1b2", phone: "+55 (11) 99999-9999", clientIp };
  const pending = setup(pendingVoucher({ payment_id: null }));
  assert.deepEqual(await pending.access.getStatus(input), {
    payment_id: null,
    preference_id: "preference-1",
    status: "pending",
  });
  assert.equal((await pending.access.reconcilePayment(input)).status, "pending");

  const paid = setup(pendingVoucher(), { status: "valid", payment_id: "456" });
  assert.deepEqual(await paid.access.reconcilePayment(input), {
    checkoutUrl: null,
    status: "paid",
    successUrl: "/pago/preference-1/456",
    syncWarning: null,
  });
});

await test("shares failed attempts between both lookups and never counts successes", async () => {
  const { access, calls } = setup(pendingVoucher());
  const right = { code: "a1b2", phone, clientIp };
  const wrong = { ...right, phone: "11988888888" };

  for (let i = 0; i < 30; i += 1) await access.reconcilePayment(right);
  for (let i = 0; i < 5; i += 1) {
    await access.getStatus(wrong);
    await assert.rejects(access.reconcilePayment(wrong), notFound);
  }
  await assert.rejects(access.getStatus(right), tooMany);
  await assert.rejects(access.reconcilePayment(right), tooMany);
  assert.equal(calls.sync, 30);
  assert.ok(await access.getStatus({ ...right, clientIp: "192.0.2.9" }));
});

await test("applies the limit to parallel requests", async () => {
  const { access } = setup(null);
  const results = await Promise.allSettled(
    Array.from({ length: 50 }, () => access.getStatus({ code: "a1b2", phone, clientIp })),
  );
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 10);
});

await test("does not count a database failure as an attempt", async () => {
  const limiter = createAttemptLimiter();
  const access = createVoucherPublicAccess({
    limiter,
    findVoucher: async () => {
      throw new Error("offline");
    },
    syncPayment: async (voucher) => ({ voucher }),
    formatSuccessUrl: () => "",
  });
  await assert.rejects(access.getStatus({ code: "a1b2", phone, clientIp }), /offline/);
  assert.equal(limiter.size, 0);
});
