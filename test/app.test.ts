import assert from "node:assert/strict";
import { test } from "node:test";
import { createLocalJWKSet, exportJWK, FlattenedSign, generateKeyPair, SignJWT } from "jose";
import { createApp } from "../src/app.ts";
import { decrypt, encrypt } from "../src/crypto.ts";
import { APP_IDENTIFIER, manifest } from "../src/manifest.ts";
import type { SaleorApi } from "../src/saleor/api.ts";
import type { Installation } from "../src/saleor/installation.ts";
import { defaultSettings } from "../src/settings.ts";

const SECRET = "s".repeat(32);
const API = "https://api.shop.ir/graphql/";
const saleor = await generateKeyPair("RS256", { extractable: true });
const stranger = await generateKeyPair("RS256", { extractable: true });
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(saleor.publicKey)), alg: "RS256", use: "sig" }] });
/** Wednesday 16 December 2026, 10:00 in Tehran. */
const morning = new Date("2026-12-16T06:30:00Z");

/** Signs like Saleor: detached, with the payload itself not encoded. */
async function sign(body: string, key = saleor.privateKey) {
  const jws = await new FlattenedSign(new TextEncoder().encode(body))
    .setProtectedHeader({ alg: "RS256", b64: false, crit: ["b64"] })
    .sign(key);
  return `${jws.protected}..${jws.signature}`;
}
const staffToken = (claims: object = {}, key = saleor.privateKey) =>
  new SignJWT({ app: "app-1", type: "thirdparty", user_permissions: ["MANAGE_SHIPPING"], ...claims })
    .setProtectedHeader({ alg: "RS256" })
    .setExpirationTime("5m")
    .sign(key);

function setUp(installation: Installation | null = { appId: "app-1", token: "app-token" }) {
  let installed = installation;
  let saved: string | null = null;
  const logs: string[] = [];
  const api = (async (token: string, query: string, variables: any) => {
    if (query.includes("updatePrivateMetadata")) {
      saved = variables.input[0].value;
      return { updatePrivateMetadata: { errors: [] } };
    }
    if (token !== "app-token") throw new Error("Saleor does not know this token");
    return { app: { id: "app-1", identifier: APP_IDENTIFIER, privateMetafield: saved } };
  }) as SaleorApi;
  const app = createApp({
    config: {
      port: 0,
      appUrl: "https://ship.shop.ir",
      saleorApiUrl: API,
      dashboardOrigin: "https://admin.shop.ir",
      secretKey: SECRET,
      dataDir: "",
      isTestShopOn: false,
    },
    keys,
    api,
    store: { get: async () => installed, set: async (next) => void (installed = next) },
    log: (message) => logs.push(message),
    now: () => morning,
  });
  const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method, headers, ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }) });
  return { send, logs, installed: () => installed, saved: () => saved, setSaved: (value: string) => void (saved = value) };
}

const checkoutEvent = (countryArea: string, city: string, settings = defaultSettings()) =>
  JSON.stringify({
    recipient: { privateMetafield: encrypt(JSON.stringify(settings), SECRET) },
    checkout: {
      channel: { currencyCode: "IRR" },
      shippingAddress: { country: { code: "IR" }, countryArea, city },
      discount: { amount: 0 },
      lines: [{ quantity: 1, undiscountedTotalPrice: { amount: 85_000_000 }, variant: { weight: { unit: "KG", value: 0.5 }, product: { weight: null, productType: { weight: null } } } }],
    },
  });
const listMethods = async (body: string, signature?: string) => {
  const { send } = setUp();
  return send("POST", "/api/webhooks/list-shipping-methods", body, { "saleor-signature": signature ?? (await sign(body)) });
};

test("a signed webhook gets the methods for Shiraz", async () => {
  const response = await listMethods(checkoutEvent("استان فارس", "شیراز"));
  assert.equal(response.status, 200);
  const offers = (await response.json()) as any[];
  assert.deepEqual(offers.map(({ id, amount }) => [id, amount]), [["courier", 0], ["pickup", 0]]);
});

test("a signed webhook gets Pishtaz post for Tehran", async () => {
  const offers = (await (await listMethods(checkoutEvent("استان تهران", "تهران"))).json()) as any[];
  assert.deepEqual(offers.map(({ id, amount }) => [id, amount]), [["pickup", 0], ["post", 900_000]]);
});

test("a webhook without Saleor's signature is refused", async () => {
  const body = checkoutEvent("استان فارس", "شیراز");
  assert.equal((await listMethods(body, await sign(body, stranger.privateKey))).status, 401);
  assert.equal((await listMethods(body, "")).status, 401);
  assert.equal((await listMethods(body.replace("شیراز", "تهران"), await sign(body))).status, 401);
});

test("settings that cannot be read give no methods instead of guessed ones", async () => {
  const body = JSON.stringify({ recipient: { privateMetafield: encrypt("{}", "x".repeat(32)) }, checkout: null });
  const { send, logs } = setUp();
  const response = await send("POST", "/api/webhooks/list-shipping-methods", body, { "saleor-signature": await sign(body) });
  assert.deepEqual(await response.json(), []);
  assert.match(logs.join(), /cannot be read/);
});

test("staff with Manage shipping read and save the methods, encrypted", async () => {
  const { send, saved } = setUp();
  const headers = { authorization: `Bearer ${await staffToken()}` };
  const first: any = await (await send("GET", "/api/settings", undefined, headers)).json();
  assert.deepEqual({ ...first }, defaultSettings());
  first.methods[2].price.toman = 95_000;
  first.methods[2].places.except = ["فارس/شيراز"];
  const answer = await send("PUT", "/api/settings", first, headers);
  assert.equal(answer.status, 200);
  const stored = JSON.parse(decrypt(saved()!, SECRET));
  assert.equal(stored.methods[2].price.toman, 95_000);
  assert.deepEqual(stored.methods[2].places.except, ["استان فارس/شیراز"]);
  assert.doesNotMatch(saved()!, /95000/);
});

test("wrong settings come back with the field to fix", async () => {
  const { send } = setUp();
  const settings: any = defaultSettings();
  settings.methods[0].days = { min: 3, max: 1 };
  const answer = await send("PUT", "/api/settings", settings, { authorization: `Bearer ${await staffToken()}` });
  assert.equal(answer.status, 422);
  assert.deepEqual(await answer.json(), { field: "methods.0.days", code: "min_above_max" });
});

test("the settings stay closed to anyone else", async () => {
  const { send } = setUp();
  const ask = async (token: string) => (await send("GET", "/api/settings", undefined, { authorization: `Bearer ${token}` })).status;
  assert.equal(await ask(await staffToken({ user_permissions: ["MANAGE_ORDERS"] })), 403);
  assert.equal(await ask(await staffToken({ app: "another-app" })), 401);
  assert.equal(await ask(await staffToken({}, stranger.privateKey)), 401);
  assert.equal(await ask(""), 401);
  assert.equal((await setUp(null).send("GET", "/api/settings")).status, 409);
});

test("the preview tidies a typed address and uses unsaved settings", async () => {
  const { send } = setUp();
  const settings: any = defaultSettings();
  settings.methods[2].price.toman = 120_000;
  const answer = await send(
    "POST",
    "/api/preview",
    { settings, countryArea: "Tehran", city: "تهران", toman: 1_000_000, weightKg: 1 },
    { authorization: `Bearer ${await staffToken()}` },
  );
  const { offers } = (await answer.json()) as any;
  assert.deepEqual(offers.map(({ id, amount }: any) => [id, amount]), [["pickup", 0], ["post", 1_200_000]]);
});

test("installing keeps the token only when Saleor says it is this app's", async () => {
  const { send, installed } = setUp(null);
  const register = (token: string, from = API) =>
    send("POST", "/api/register", { auth_token: token }, { "saleor-api-url": from });
  assert.equal((await register("app-token", "https://evil.example/graphql/")).status, 403);
  assert.equal((await register("someone-else")).status, 403);
  assert.equal(installed(), null);
  assert.equal((await register("app-token")).status, 200);
  assert.deepEqual(installed(), { appId: "app-1", token: "app-token" });
});

test("the manifest asks Saleor for delivery options with the weights and the settings", () => {
  const { webhooks, permissions } = manifest("https://ship.shop.ir");
  assert.deepEqual(permissions, ["MANAGE_SHIPPING"]);
  assert.deepEqual(webhooks[0]!.syncEvents, ["SHIPPING_LIST_METHODS_FOR_CHECKOUT"]);
  assert.match(webhooks[0]!.query, /privateMetafield/);
  assert.match(webhooks[0]!.query, /productType \{ weight/);
});

test("a shop's own site may load the address helper", async () => {
  const { send } = setUp();
  const response = await send("GET", "/static/iran-address.js");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal((await send("GET", "/static/dashboard.js")).headers.get("access-control-allow-origin"), null);
});
