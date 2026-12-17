/**
 * A pretend shop for trying shipping on this computer. It talks to Saleor like a real frontend, as an anonymous
 * shopper, and tidies the address with public/iran-address.js first, as a real frontend should. Off unless
 * TEST_SHOP=true.
 */
import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { html } from "hono/html";
import { normalizeIranAddress, provinces } from "../public/iran-address.js";
import type { Config } from "./config.ts";

const CHANNEL = "iran";
const PATH = "/test-shop";
const CHECKOUT = `id
  shippingAddress { countryArea city postalCode phone streetAddress1 }
  shippingMethods { id name price { amount } minimumDeliveryDays maximumDeliveryDays description }
  deliveryMethod { ... on ShippingMethod { id name } }
  subtotalPrice { gross { amount } } shippingPrice { gross { amount } } totalPrice { gross { amount } }
  lines { quantity variant { name product { name } } }`;

const toman = (rials: number) => `${(rials / 10).toLocaleString("fa-IR")} تومان`;
const days = (min: number | null, max: number | null) =>
  max === 0 ? "همان روز" : min === max ? `${min} روز` : `${min ?? "?"} تا ${max ?? "?"} روز`;

export function addTestShop(app: Hono, config: Config) {
  async function saleor(query: string, variables: object = {}): Promise<any> {
    const response = await fetch(config.saleorApiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const answer = (await response.json()) as { data: any; errors?: { message: string }[] };
    if (answer.errors?.[0]) throw new Error(answer.errors[0].message);
    return answer.data;
  }

  const layout = (content: unknown) => html`<!doctype html>
    <html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>فروشگاه آزمایشی ارسال</title>
    <style>
      @font-face { font-family: Vazirmatn; src: url(/static/fonts/vazirmatn.woff2); font-weight: 100 900; }
      body { font: 16px/1.9 Vazirmatn, system-ui, sans-serif; max-width: 38rem; margin: 2rem auto; padding: 0 1rem; color: #222; }
      button { font: inherit; padding: .4rem 1rem; border-radius: 8px; border: 1px solid #888; background: #fff; cursor: pointer; }
      fieldset { border: 1px solid #ccc; border-radius: 8px; margin: 1rem 0; } label { display: block; margin: .3rem 0; }
      input[type=text] { font: inherit; padding: .3rem .6rem; width: 16rem; }
      .bad { color: #a00; } .muted { color: #666; font-size: 14px; }
    </style></head>
    <body><h1>فروشگاه آزمایشی ارسال</h1>${content}</body></html>`;

  app.get(PATH, async (c) => {
    const id = getCookie(c, "test-shipping-checkout");
    const message = c.req.query("message");
    const notice = message ? html`<p role="alert" class="bad"><strong>${message}</strong></p>` : "";
    const checkout = id ? (await saleor(`query($id: ID!) { checkout(id: $id) { ${CHECKOUT} } }`, { id })).checkout : null;
    if (!checkout) {
      const { products } = await saleor(
        `query($channel: String!) { products(first: 20, channel: $channel) { edges { node { name variants {
          id name pricing { price { gross { amount } } } } } } } }`,
        { channel: CHANNEL },
      );
      const variants = products.edges.flatMap(({ node }: any) =>
        node.variants.filter((v: any) => v.pricing?.price).map((v: any) => ({ ...v, title: `${node.name} ${v.name}` })),
      );
      const input = (name: string, label: string, value: string) =>
        html`<label>${label}<br><input type="text" name="${name}" value="${value}"></label>`;
      return c.html(
        layout(html`${notice}<form method="post" action="${PATH}/new">
          <fieldset><legend>کالا</legend>
          ${variants.map(
            (v: any, index: number) => html`<label><input type="radio" name="variant" value="${v.id}" ${index === 0 ? "checked" : ""}>
              ${v.title}، ${toman(v.pricing.price.gross.amount)}</label>`,
          )}</fieldset>
          <fieldset><legend>نشانی، همان‌طور که خریدار می‌نویسد</legend>
            ${input("countryArea", "استان", "فارس")}
            ${input("city", "شهر", "شيراز")}
            ${input("streetAddress1", "نشانی", "خیابان زند، پلاک ۱۲")}
            ${input("postalCode", "کد پستی", "۷۱۳۴۵-۶۷۸۹۰")}
            ${input("phone", "تلفن همراه", "۰۹۱۷۱۲۳۴۵۶۷")}
            <label><input type="checkbox" name="tidy" value="yes" checked> پیش از فرستادن مرتب شود (کاری که فروشگاه شما باید بکند)</label>
            <p class="muted">استان‌ها: ${provinces.map(({ name }) => name.replace("استان ", "")).join("، ")}</p>
          </fieldset><button>ادامه</button></form>`),
      );
    }
    const chosen = checkout.deliveryMethod?.id;
    const a = checkout.shippingAddress;
    return c.html(
      layout(html`${notice}
        <p>${checkout.lines.map((line: any) => `${line.variant.product.name} × ${line.quantity}`).join("، ")}</p>
        <p class="muted">نشانی ذخیره‌شده در سلیور: ${a.countryArea}، ${a.city}، ${a.streetAddress1}، کد پستی <span dir="ltr">${a.postalCode}</span>، <span dir="ltr">${a.phone}</span></p>
        <form method="post" action="${PATH}/method"><fieldset><legend>روش ارسال</legend>
          ${checkout.shippingMethods.map(
            (m: any) => html`<label><input type="radio" name="method" value="${m.id}" ${m.id === chosen ? "checked" : ""}>
              <strong>${m.name}</strong>، ${m.price.amount ? toman(m.price.amount) : "رایگان"}، ${days(m.minimumDeliveryDays, m.maximumDeliveryDays)}
              <br><span class="muted">${m.description ?? ""}</span></label>`,
          )}
          ${checkout.shippingMethods.length ? "" : "هیچ روش ارسالی برای این نشانی نیست."}</fieldset><button>انتخاب</button></form>
        <p>کالاها: ${toman(checkout.subtotalPrice.gross.amount)}<br>ارسال: ${toman(checkout.shippingPrice.gross.amount)}<br>
          <strong>جمع: ${toman(checkout.totalPrice.gross.amount)}</strong></p>
        <form method="post" action="${PATH}/leave"><button>سبد تازه</button></form>`),
    );
  });

  const back = (message: string) => `${PATH}?message=${encodeURIComponent(message)}`;

  app.post(`${PATH}/new`, async (c) => {
    const form = await c.req.parseBody();
    const typed = {
      firstName: "سارا",
      lastName: "آزمایشی",
      streetAddress1: String(form.streetAddress1 ?? ""),
      city: String(form.city ?? ""),
      countryArea: String(form.countryArea ?? ""),
      postalCode: String(form.postalCode ?? ""),
      phone: String(form.phone ?? ""),
      country: "IR",
    };
    const address = form.tidy === "yes" ? normalizeIranAddress(typed) : typed;
    const { checkoutCreate } = await saleor(
      `mutation($input: CheckoutCreateInput!) { checkoutCreate(input: $input) {
        checkout { id } errors { field message code } } }`,
      {
        input: {
          channel: CHANNEL,
          email: "shopper@example.com",
          lines: [{ variantId: form.variant, quantity: 1 }],
          shippingAddress: address,
          billingAddress: address,
          languageCode: "FA_IR",
        },
      },
    );
    if (checkoutCreate.errors[0]) {
      const { field, code } = checkoutCreate.errors[0];
      return c.redirect(back(`سلیور نشانی را نپذیرفت: ${field} ${code}`));
    }
    setCookie(c, "test-shipping-checkout", checkoutCreate.checkout.id, { path: PATH, httpOnly: true, sameSite: "Lax" });
    return c.redirect(PATH);
  });

  app.post(`${PATH}/method`, async (c) => {
    const id = getCookie(c, "test-shipping-checkout");
    const { method } = await c.req.parseBody();
    const { checkoutDeliveryMethodUpdate } = await saleor(
      `mutation($id: ID!, $method: ID!) { checkoutDeliveryMethodUpdate(id: $id, deliveryMethodId: $method) {
        errors { field message code } } }`,
      { id, method },
    );
    const error = checkoutDeliveryMethodUpdate.errors[0];
    return c.redirect(error ? back(`${error.code} ${error.message ?? ""}`) : PATH);
  });

  app.post(`${PATH}/leave`, (c) => {
    deleteCookie(c, "test-shipping-checkout", { path: PATH });
    return c.redirect(PATH);
  });
}
