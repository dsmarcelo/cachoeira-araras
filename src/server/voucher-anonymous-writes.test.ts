import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import superjson from "superjson";

// Loads the real appRouter in plain Node: resolves the app's import style,
// compiles its TypeScript and replaces the database and Mercado Pago with fakes.
const writes: string[] = [];
Object.assign(globalThis, { testWrites: writes });

const stubs: Record<string, string> = {
  "server-only": "",
  // next-auth's CommonJS default exports need a bundler; callers here have no
  // session, so only the roles are needed.
  "@/server/auth": `
    export const USER_ROLES = ["admin", "employee"];
    export const getServerAuthSession = async () => null;`,
  "@/server/db": `
    export const db = {
      voucher: {
        create: async () => (globalThis.testWrites.push("db.voucher.create"), {}),
      },
      siteSetting: { findMany: async () => [], findUnique: async () => null },
    };`,
  mercadopago: `
    export class MercadoPagoConfig {}
    export class Preference {
      async create() {
        globalThis.testWrites.push("preference.create");
        return {};
      }
    }`,
};

const srcUrl = new URL("../", import.meta.url);
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in stubs) {
      return { url: `stub:${specifier}`, shortCircuit: true };
    }

    const isAlias = specifier.startsWith("@/");
    if (isAlias || specifier.startsWith(".")) {
      const base = isAlias
        ? new URL(specifier.slice(2), srcUrl)
        : new URL(specifier, context.parentURL);
      const found = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"]
        .map((suffix) => fileURLToPath(base) + suffix)
        .find(isFile);
      if (found) {
        return { url: pathToFileURL(found).href, shortCircuit: true };
      }
    }

    // Packages without an exports map, such as next/headers.
    try {
      return nextResolve(specifier, context);
    } catch {
      return nextResolve(`${specifier}.js`, context);
    }
  },
  load(url, context, nextLoad) {
    if (url.startsWith("stub:")) {
      return {
        format: "module",
        source: stubs[url.slice("stub:".length)],
        shortCircuit: true,
      };
    }
    if (url.startsWith(srcUrl.href) && /\.tsx?$/.test(url)) {
      const { outputText } = ts.transpileModule(
        readFileSync(fileURLToPath(url), "utf8"),
        {
          fileName: fileURLToPath(url),
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
          },
        },
      );
      return { format: "module", source: outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

Object.assign(process.env, {
  SKIP_ENV_VALIDATION: "1",
  URL: "http://127.0.0.1",
  DATABASE_URL: "postgresql://dummy:dummy@127.0.0.1:1/dummy",
  MERCADOPAGO_TOKEN: "dummy",
});
globalThis.fetch = async () => {
  throw new Error("Network access is not allowed in this test");
};

const { fetchRequestHandler } = await import("@trpc/server/adapters/fetch");
const { appRouter } = await import("@/server/api/root");
const { db } = await import("@/server/db");

/** Calls a mutation over tRPC's HTTP protocol as a visitor without a session. */
async function callAnonymously(path: string, input: object) {
  const response = await fetchRequestHandler({
    endpoint: "/api/trpc",
    req: new Request(`http://127.0.0.1/api/trpc/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(superjson.serialize(input)),
    }),
    router: appRouter,
    createContext: () => ({ db, session: null, headers: new Headers() }),
  });
  return response.status;
}

const counts = { adults: 1, elderly: 0, adults_pool: 0, elderly_pool: 0 };
const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);

for (const [path, input] of [
  [
    "voucher.create",
    {
      ...counts,
      name: "Test",
      phone: "11999999999",
      code: "test",
      price: 1,
      valid: true,
      status: "valid",
      preference_id: "test",
      payment_id: "test",
      expires_at: tomorrow,
    },
  ],
  [
    "mercadopago.create",
    {
      ...counts,
      code: "test",
      id: "test",
      title: "Test",
      description: "Test",
      intendedDate: tomorrow,
      name: "Test",
      surname: "Test",
      phone: "11999999999",
    },
  ],
] as const) {
  void test(`anonymous callers cannot use ${path}`, async () => {
    writes.length = 0;

    const status = await callAnonymously(path, input);

    assert.deepEqual([...writes], []);
    assert.ok(status === 401 || status === 404, `unexpected status ${status}`);
  });
}

void test("voucher.startCheckout stays public", async () => {
  // Invalid input is rejected after any auth check, so 400 means none applies.
  assert.equal(await callAnonymously("voucher.startCheckout", {}), 400);
});
