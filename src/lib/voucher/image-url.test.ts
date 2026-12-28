import assert from "node:assert/strict";
import test from "node:test";
import { buildVoucherImageUrl, readVoucherImageParams } from "./image-url.ts";

const fields = {
  name: "João & Ana",
  phone: "(11) 99999-9999",
  quantity: "2 inteiras",
  price: 150.5,
  status: "valid",
  code: "a1b2",
  expires_at: "10/10/2026",
};

await test("builds an image URL and reads every field back", () => {
  const url = new URL(buildVoucherImageUrl("https://example.com", fields));
  assert.equal(url.pathname, "/api/og");
  assert.deepEqual(readVoucherImageParams(url.searchParams), fields);
});

await test("needs name, phone, quantity, status and code", () => {
  for (const field of ["name", "phone", "quantity", "status", "code"]) {
    const params = new URLSearchParams({ ...fields, price: "150.5" });
    params.delete(field);
    assert.equal(readVoucherImageParams(params), null, field);
  }
});
