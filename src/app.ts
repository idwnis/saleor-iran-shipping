import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { JWTVerifyGetKey } from "jose";
import { normalizeIranAddress } from "../public/iran-address.js";
import { type CheckoutPayload, readCheckout } from "./checkout.ts";
import type { Config } from "./config.ts";
import { decrypt, encrypt } from "./crypto.ts";
import { APP_IDENTIFIER, manifest } from "./manifest.ts";
import { dashboardPage } from "./pages.ts";
import { offersFor } from "./quote.ts";
import { readOwnApp, type SaleorApi, SaleorError, saveOwnSettings } from "./saleor/api.ts";
import type { Installation, InstallationStore } from "./saleor/installation.ts";
import { checkStaff, isSignedBySaleor } from "./saleor/keys.ts";
import { defaultSettings, parseSettings, readSettings, type Settings, SettingsError } from "./settings.ts";

export interface Deps {
  config: Config;
  keys: JWTVerifyGetKey;
  api: SaleorApi;
  store: InstallationStore;
  log?: (message: string) => void;
  now?: () => Date;
}

interface ListMethodsEvent {
  recipient: { privateMetafield: string | null } | null;
  checkout?: CheckoutPayload | null;
  /** Saleor sends the payload even when parts of the query failed. */
  errors?: { message: string; path?: string[] }[];
}

const sameAddress = (a: string | undefined, b: string) => {
  try {
    return new URL(a ?? "").href.replace(/\/$/, "") === b.replace(/\/$/, "");
  } catch {
    return false;
  }
};

/** Files a shop's own frontend may load from another site. */
const SHARED_FILES = ["/static/iran-address.js", "/static/iran-places.js"];

export function createApp({ config, keys, api, store, log = console.log, now = () => new Date() }: Deps) {
  const app = new Hono();
  const openSettings = (saved: string | null | undefined): Settings =>
    saved ? parseSettings(decrypt(saved, config.secretKey)) : defaultSettings();

  app.onError((error, c) => {
    // Only the kind of error: messages from libraries may repeat what was sent.
    log(`${c.req.method} ${c.req.path} failed: ${error instanceof SaleorError ? error.message : error.name}`);
    return c.json({ error: error instanceof SaleorError ? "saleor" : "unexpected" }, 500);
  });
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    if (SHARED_FILES.includes(c.req.path)) {
      c.header("Access-Control-Allow-Origin", "*");
      c.header("Cache-Control", "public, max-age=3600");
    }
  });
  app.use("/api/*", bodyLimit({ maxSize: 1024 * 1024 }));
  app.get("/health", (c) => c.json({ status: "ok" }));
  app.use("/static/*", serveStatic({ root: "public", rewriteRequestPath: (path) => path.replace(/^\/static/, "") }));

  /* ---------- installing ---------- */

  app.get("/api/manifest", (c) => c.json(manifest(config.appUrl)));

  app.post("/api/register", async (c) => {
    if (!sameAddress(c.req.header("saleor-api-url"), config.saleorApiUrl)) {
      log("Installation refused: it did not come from SALEOR_API_URL.");
      return c.json({ error: "unknown_saleor" }, 403);
    }
    const { auth_token: token } = (await c.req.json().catch(() => ({}))) as { auth_token?: unknown };
    if (typeof token !== "string" || !token) return c.json({ error: "no_token" }, 400);
    // Anyone can call this address, so Saleor itself has to say whom the token belongs to.
    const own = await readOwnApp(api, token).catch(() => null);
    if (own?.identifier !== APP_IDENTIFIER) return c.json({ error: "wrong_token" }, 403);
    await store.set({ appId: own.id, token });
    log("Installed.");
    return c.json({ success: true });
  });

  /* ---------- the webhook ---------- */

  app.post("/api/webhooks/list-shipping-methods", async (c) => {
    const body = await c.req.text();
    if (!(await isSignedBySaleor(keys, body, c.req.header("saleor-signature")))) {
      return c.json({ error: "signature" }, 401);
    }
    const event = JSON.parse(body) as ListMethodsEvent;
    for (const error of event.errors ?? []) log(`Saleor could not fill ${error.path?.join(".") ?? "the query"}: ${error.message}`);
    let settings: Settings;
    try {
      settings = openSettings(event.recipient?.privateMetafield);
    } catch (error) {
      // No methods is safer than guessed ones. The settings page says the same.
      log(`The saved settings cannot be read (${error instanceof Error ? error.name : "unknown"}); no methods offered.`);
      return c.json([]);
    }
    return c.json(offersFor(settings, readCheckout(event.checkout), now()));
  });

  /* ---------- pages in the dashboard ---------- */

  app.get("/dashboard/*", (c) => dashboardPage(c, config));
  app.get("/dashboard", (c) => dashboardPage(c, config));

  type StaffAnswer = (c: Context, installation: Installation) => Promise<Response>;
  const forStaff = (answer: StaffAnswer) => async (c: Context) => {
    const installation = await store.get();
    if (!installation) return c.json({ error: "not_installed" }, 409);
    const token = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    const check = await checkStaff(keys, token, installation.appId);
    if (check !== "ok") return c.json({ error: check }, check === "signed_out" ? 401 : 403);
    c.header("Cache-Control", "no-store");
    return answer(c, installation);
  };
  const loadSettings = async ({ token }: Installation) => openSettings((await readOwnApp(api, token))?.privateMetafield);
  const refused = (c: Context, error: unknown) => {
    if (error instanceof SettingsError) return c.json({ field: error.field, code: error.code }, 422);
    throw error;
  };

  app.get(
    "/api/settings",
    forStaff(async (c, installation) => {
      try {
        return c.json(await loadSettings(installation));
      } catch (error) {
        if (error instanceof SaleorError) throw error;
        return c.json({ ...defaultSettings(), unreadable: true });
      }
    }),
  );

  app.put(
    "/api/settings",
    forStaff(async (c, installation) => {
      try {
        const next = readSettings(await c.req.json().catch(() => null));
        await saveOwnSettings(api, installation.token, installation.appId, encrypt(JSON.stringify(next), config.secretKey));
        return c.json(next);
      } catch (error) {
        return refused(c, error);
      }
    }),
  );

  /** What a buyer at this address would see, with the settings on the page, saved or not. */
  app.post(
    "/api/preview",
    forStaff(async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as {
        settings?: unknown;
        countryArea?: string;
        city?: string;
        toman?: number;
        weightKg?: number;
      };
      try {
        const settings = readSettings(body.settings);
        const address = normalizeIranAddress({ country: "IR", countryArea: body.countryArea ?? "", city: body.city ?? "" });
        const order = {
          currency: "IRR",
          address: { country: "IR", countryArea: address.countryArea, city: address.city },
          subtotal: Math.max(0, Number(body.toman) || 0) * 10,
          weightKg: Math.max(0, Number(body.weightKg) || 0),
        };
        return c.json({ offers: offersFor(settings, order, now()) });
      } catch (error) {
        return refused(c, error);
      }
    }),
  );

  return app;
}
