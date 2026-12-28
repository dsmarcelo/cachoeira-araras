import assert from "node:assert/strict";
import test from "node:test";
import { parseSavedVoucher, serializeSavedVoucher } from "./saved-voucher.ts";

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
  }
});
