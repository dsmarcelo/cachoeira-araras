import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_SAVED_VOUCHERS,
  parseSavedVoucher,
  parseSavedVouchers,
  removeSavedVouchers,
  serializeSavedVoucher,
  serializeSavedVouchers,
  upsertSavedVoucher,
} from "./saved-voucher.ts";

await test("reads back a saved code and phone", () => {
  assert.deepEqual(
    parseSavedVoucher(serializeSavedVoucher("a1b2", "11999999999")),
    { code: "a1b2", phone: "11999999999" },
  );
});

await test("treats every other value as a plain code without a phone", () => {
  for (const raw of ["a1b2", "1234", "null", "true", '"a1b2"', "[1]", "{}", '{"code":1234}', '{"code":']) {
    assert.deepEqual(parseSavedVoucher(raw), { code: raw, phone: null }, raw);
  }
});

await test("ignores a phone that is not text", () => {
  assert.deepEqual(parseSavedVoucher('{"code":"a1b2","phone":11}'), {
    code: "a1b2",
    phone: null,
  });
});

await test("returns null for a missing or empty cookie", () => {
  for (const raw of [undefined, "", "  "]) {
    assert.equal(parseSavedVoucher(raw), null);
    assert.deepEqual(parseSavedVouchers(raw), []);
  }
});

await test("appends multiple vouchers without overwriting earlier ones", () => {
  const first = upsertSavedVoucher(undefined, { code: "A1B2", phone: "11999999999" });
  const second = upsertSavedVoucher(first, { code: "c3d4", phone: "11988888888" });

  assert.deepEqual(parseSavedVouchers(second), [
    { code: "c3d4", phone: "11988888888" },
    { code: "a1b2", phone: "11999999999" },
  ]);
  assert.deepEqual(parseSavedVoucher(second), {
    code: "c3d4",
    phone: "11988888888",
  });
});

await test("deduplicates by code and moves updated voucher to the front", () => {
  const v1 = serializeSavedVoucher("a1b2", "11999999999");
  const withSecond = upsertSavedVoucher(v1, { code: "c3d4", phone: "11988888888" });
  const updatedFirst = upsertSavedVoucher(withSecond, {
    code: "A1B2",
    phone: "11977777777",
  });

  assert.deepEqual(parseSavedVouchers(updatedFirst), [
    { code: "a1b2", phone: "11977777777" },
    { code: "c3d4", phone: "11988888888" },
  ]);
});

await test("caps the saved list at MAX_SAVED_VOUCHERS", () => {
  let cookie: string | undefined;
  for (let i = 0; i < MAX_SAVED_VOUCHERS + 4; i += 1) {
    cookie = upsertSavedVoucher(cookie, {
      code: `v${String(i).padStart(3, "0")}`,
      phone: "11999999999",
    });
  }

  const parsed = parseSavedVouchers(cookie);
  assert.equal(parsed.length, MAX_SAVED_VOUCHERS);
  assert.equal(parsed[0]?.code, `v${String(MAX_SAVED_VOUCHERS + 3).padStart(3, "0")}`);
});

await test("removes a single voucher and returns null when the last is removed", () => {
  const cookie = serializeSavedVouchers([
    { code: "a1b2", phone: "11999999999" },
    { code: "c3d4", phone: "11988888888" },
  ]);

  const afterFirstRemove = removeSavedVouchers(cookie, ["A1B2"]);
  assert.deepEqual(parseSavedVouchers(afterFirstRemove ?? undefined), [
    { code: "c3d4", phone: "11988888888" },
  ]);

  const afterSecondRemove = removeSavedVouchers(afterFirstRemove ?? undefined, ["c3d4"]);
  assert.equal(afterSecondRemove, null);
});
