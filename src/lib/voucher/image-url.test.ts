import assert from "node:assert/strict";
import test from "node:test";
import { buildVoucherImageUrl, readVoucherImageParams } from "./image-url.ts";

const fields = {
  name: "João & Ana",
  quantity: "2 inteiras",
  price: 150.5,
  status: "valid",
  code: "a1b2",
  expires_at: "10/10/2026",
};

await test("builds an image URL without the phone and reads it back", () => {
  const voucher = { ...fields, phone: "11999999999" };
  const url = new URL(buildVoucherImageUrl("https://example.com", voucher));
  assert.equal(url.pathname, "/api/og");
  assert.equal(url.searchParams.has("phone"), false);
  assert.ok(!url.href.includes("999999999"));
  assert.deepEqual(readVoucherImageParams(url.searchParams), fields);
});

await test("accepts an older image URL and ignores its phone", () => {
  const params = new URLSearchParams({
    ...fields,
    price: "150.5",
    phone: "(11) 99999-9999",
  });
  assert.deepEqual(readVoucherImageParams(params), fields);
});

await test("needs name, quantity, status and code", () => {
  for (const field of ["name", "quantity", "status", "code"]) {
    const params = new URLSearchParams({ ...fields, price: "150.5" });
    params.delete(field);
    assert.equal(readVoucherImageParams(params), null, field);
  }
});
