import assert from "node:assert/strict";
import test from "node:test";
import type { Voucher } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { pendingVoucher } from "./voucher-payment-test-fixtures.ts";
import { serializeSavedVouchers } from "../lib/voucher/saved-voucher.ts";
import {
  createAttemptLimiter,
  createVoucherPublicAccess,
  getClientIp,
  INVALID_PHONE_MESSAGE,
  normalizeBrazilianPhone,
  phonesMatch,
  WHATSAPP_RESEND_GENERIC_MESSAGE,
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
  const calls = { find: 0, sync: 0, checkout: 0 };
  const access = createVoucherPublicAccess({
    limiter: createAttemptLimiter(),
    findVoucher: async (code) => {
      calls.find += 1;
      return voucher?.code === code ? voucher : null;
    },
    syncPayment: async (match) => {
      calls.sync += 1;
      return { voucher: { ...match, ...synced }, syncError: null };
    },
    formatSuccessUrl: (preferenceId, paymentId) =>
      `/pago/${preferenceId}/${paymentId}`,
    getCheckoutUrl: async (preferenceId) => {
      calls.checkout += 1;
      return `/checkout/${preferenceId}`;
    },
  });
  return { access, calls };
}

function rejectsWith(expected: typeof notFound) {
  return (error: unknown) => {
    assert.ok(error instanceof TRPCError);
    assert.deepEqual({ code: error.code, message: error.message }, expected);
    return true;
  };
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
    const input = { code: "a1b2", phone: typedPhone };
    await assert.rejects(
      access.reconcilePayment({ ...input, clientIp }),
      rejectsWith(notFound),
      name,
    );
    await assert.rejects(
      access.refreshSaved(JSON.stringify(input), clientIp),
      rejectsWith(notFound),
      name,
    );
    assert.deepEqual(calls, { find: 2, sync: 0, checkout: 0 }, name);
  }
});

await test("offers checkout only for a pending voucher, typed or saved", async () => {
  const input = { code: "a1b2", phone: "+55 (11) 99999-9999" };
  const cases = [
    [{ payment_id: null }, { type: "pending", url: "/checkout/preference-1" }, 1],
    [{ status: "valid", payment_id: null }, { type: "no-pending-payment" }, 0],
    [{ status: "redeemed", payment_id: null }, { type: "no-pending-payment" }, 0],
    [{ status: "valid", payment_id: "456" }, { type: "paid", url: "/pago/preference-1/456" }, 0],
  ] satisfies [Partial<Voucher>, object, number][];

  for (const [synced, outcome, checkouts] of cases) {
    const { access, calls } = setup(pendingVoucher(), synced);
    const expected = { code: "a1b2", syncWarning: null, ...outcome };
    const typed = await access.reconcilePayment({ ...input, clientIp });
    assert.deepEqual(typed, expected);
    assert.equal(calls.checkout, checkouts);

    const saved = await access.refreshSaved(JSON.stringify(input), clientIp);
    assert.deepEqual(saved, expected);
    assert.ok(!/9999|phone/.test(JSON.stringify(saved)), "no phone in the result");
  }
});

await test("treats a voucher removed during the check as not found", async () => {
  const { access, calls } = setup(pendingVoucher(), { deletedAt: new Date() });
  await assert.rejects(
    access.reconcilePayment({ code: "a1b2", phone, clientIp }),
    rejectsWith(notFound),
  );
  assert.equal(calls.checkout, 0);
});

await test("asks for the phone when the cookie has only the code", async () => {
  const { access, calls } = setup(pendingVoucher({ code: "1234" }));
  assert.deepEqual(await access.refreshSaved("1234", clientIp), {
    type: "phone-needed",
    code: "1234",
  });
  assert.deepEqual(await access.refreshSaved(undefined, clientIp), { type: "none" });
  assert.equal(calls.find, 0);
});

await test("rejects a tampered cookie without a lookup", async () => {
  const { access, calls } = setup(pendingVoucher());
  for (const cookie of [
    '{"code":',
    '{"code":1234,"phone":"11999999999"}',
    `{"code":"${"a".repeat(500)}","phone":"${phone}"}`,
    '{"code":"a1\\u0000","phone":"11999999999"}',
    "[]",
  ]) {
    await assert.rejects(access.refreshSaved(cookie, clientIp), rejectsWith(notFound), cookie);
  }
  assert.equal(calls.find, 0);
});

await test("shares failed attempts between typed and saved lookups and never counts successes", async () => {
  const { access, calls } = setup(pendingVoucher());
  const right = { code: "a1b2", phone };
  const wrong = { code: "a1b2", phone: "11988888888" };

  for (let i = 0; i < 30; i += 1) await access.refreshSaved(JSON.stringify(right), clientIp);
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(access.refreshSaved(JSON.stringify(wrong), clientIp), rejectsWith(notFound));
    await assert.rejects(access.reconcilePayment({ ...wrong, clientIp }), rejectsWith(notFound));
  }
  await assert.rejects(access.refreshSaved(JSON.stringify(right), clientIp), rejectsWith(tooMany));
  await assert.rejects(access.reconcilePayment({ ...right, clientIp }), rejectsWith(tooMany));
  assert.equal(calls.sync, 30);
  assert.ok(await access.reconcilePayment({ ...right, clientIp: "192.0.2.9" }));
});

await test("applies the limit to parallel requests", async () => {
  const { access, calls } = setup(null);
  await Promise.allSettled(
    Array.from({ length: 50 }, () =>
      access.reconcilePayment({ code: "a1b2", phone, clientIp }),
    ),
  );
  assert.equal(calls.find, 10);
});

await test("normalizes uppercase voucher codes before lookup", async () => {
  const { access } = setup(pendingVoucher({ code: "a1b2" }));
  const result = await access.reconcilePayment({
    code: " A1B2 ",
    phone,
    clientIp,
  });
  assert.equal(result.type, "pending");
  assert.equal(result.code, "a1b2");

  const saved = await access.refreshSaved(
    JSON.stringify({ code: "A1B2", phone }),
    clientIp,
  );
  assert.equal(saved.type, "pending");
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
    getCheckoutUrl: async () => null,
  });
  await assert.rejects(
    access.reconcilePayment({ code: "a1b2", phone, clientIp }),
    /offline/,
  );
  assert.equal(limiter.size, 0);
});

await test("refreshes multiple saved vouchers and prunes missing ones without leaking phones", async () => {
  const paidVoucher = pendingVoucher({
    id: 2,
    code: "c3d4",
    status: "valid",
    valid: true,
    payment_id: "789",
    preference_id: "pref-2",
    adults: 3,
  });
  const pending = pendingVoucher({ id: 1, code: "a1b2", adults: 2 });
  const vouchersByCode = new Map<string, Voucher>([
    [paidVoucher.code, paidVoucher],
    [pending.code, pending],
  ]);

  const access = createVoucherPublicAccess({
    limiter: createAttemptLimiter(),
    findVoucher: async (code) => vouchersByCode.get(code) ?? null,
    syncPayment: async (voucher) => ({ voucher, syncError: null }),
    formatSuccessUrl: (preferenceId, paymentId) =>
      `/pago/${preferenceId}/${paymentId}`,
    getCheckoutUrl: async (preferenceId) => `/checkout/${preferenceId}`,
  });

  const cookie = serializeSavedVouchers([
    { code: "c3d4", phone },
    { code: "a1b2", phone },
    { code: "gone", phone },
    { code: "9999", phone: null },
  ]);

  const result = await access.refreshSavedList(cookie, clientIp);
  assert.deepEqual(result.removedCodes, ["gone"]);
  assert.equal(result.vouchers.length, 3);
  assert.equal(result.vouchers[0]?.type, "paid");
  assert.equal(result.vouchers[0]?.code, "c3d4");
  assert.equal(result.vouchers[1]?.type, "pending");
  assert.equal(result.vouchers[1]?.code, "a1b2");
  assert.deepEqual(result.vouchers[2], { type: "phone-needed", code: "9999" });
  assert.ok(!/999999999|phone":/.test(JSON.stringify(result)), "no phone in result");
});

await test("resends active vouchers via WhatsApp with generic response and rate limit", async () => {
  const sent: Array<{ phone: string; body: string }> = [];
  const activePaid = pendingVoucher({
    id: 1,
    code: "a1b2",
    status: "valid",
    valid: true,
    payment_id: "555",
    adults: 2,
  });
  const activePending = pendingVoucher({
    id: 2,
    code: "c3d4",
    status: "pending",
    payment_id: null,
    adults: 1,
  });
  const redeemed = pendingVoucher({
    id: 3,
    code: "r1r2",
    status: "redeemed",
    payment_id: "777",
  });

  const access = createVoucherPublicAccess({
    limiter: createAttemptLimiter(),
    resendLimiter: createAttemptLimiter({ limit: 2, windowMs: 15 * 60 * 1000 }),
    findVoucher: async () => null,
    findActiveVouchersByPhone: async () => [activePaid, activePending, redeemed],
    syncPayment: async (voucher) => ({ voucher }),
    formatSuccessUrl: (preferenceId, paymentId) =>
      `/pago/${preferenceId}/${paymentId}`,
    formatVoucherUrl: (code, paymentId) =>
      `https://example.com/voucher?code=${code}&pid=${paymentId}`,
    lookupPageUrl: "https://example.com/voucher",
    sendWhatsApp: async (payload) => {
      sent.push(payload);
    },
    getCheckoutUrl: async () => null,
  });

  // Invalid phone is rejected before rate limiting.
  await assert.rejects(
    access.resendVouchersByPhone({ phone: "123", clientIp }),
    (error: unknown) =>
      error instanceof TRPCError &&
      error.code === "BAD_REQUEST" &&
      error.message === INVALID_PHONE_MESSAGE,
  );

  // Matching phone sends only active (valid + pending) vouchers.
  const first = await access.resendVouchersByPhone({
    phone: "+55 (11) 99999-9999",
    clientIp,
  });
  assert.deepEqual(first, { message: WHATSAPP_RESEND_GENERIC_MESSAGE });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.phone, "11999999999");
  assert.match(sent[0]?.body ?? "", /A1B2/);
  assert.match(
    sent[0]?.body ?? "",
    /https:\/\/example\.com\/voucher\?code=a1b2&pid=555/,
  );
  assert.match(sent[0]?.body ?? "", /C3D4/);
  assert.doesNotMatch(sent[0]?.body ?? "", /R1R2/);

  // Non-matching phone gets the exact same generic message without sending.
  const noMatch = await access.resendVouchersByPhone({
    phone: "11988888888",
    clientIp,
  });
  assert.deepEqual(noMatch, { message: WHATSAPP_RESEND_GENERIC_MESSAGE });
  assert.equal(sent.length, 1);

  // Third call from the same IP is rate-limited.
  await assert.rejects(
    access.resendVouchersByPhone({ phone: "11977777777", clientIp }),
    rejectsWith(tooMany),
  );
});
