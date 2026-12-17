# Iranian shipping for Saleor

Delivery methods by province, town and weight, set up inside the Saleor dashboard, in Persian or English.

Saleor's own shipping zones know countries and postcode ranges only, so they cannot price Shiraz differently from Tehran. This app answers Saleor whenever a checkout needs its delivery options, and decides from the buyer's province and town.

It also brings a list of Iran's provinces and towns and a small helper that tidies an address before it reaches Saleor. Without the helper, Saleor refuses «فارس» (it wants «استان فارس») and stores postcodes in Persian digits as typed.

## In the dashboard

Open **سفارش‌ها › روش‌های ارسال** (Orders › Shipping methods). Each method has:

- a name and a short description for buyers
- where it delivers: all of Iran, or chosen provinces and towns, with towns left out
- a price, fixed or by weight: the first kilo, each further kilo, and other prices for some provinces
- a free-shipping amount
- the fewest and most days to arrive
- a same-day cut-off time (Iran time), and closed days such as Friday

The day of sending is added to the description by itself: «ارسال امروز», «ارسال فردا», «ارسال شنبه». Prices are typed in toman; Saleor receives rials.

**آزمایش با یک نشانی** (Try an address) at the bottom shows what a buyer at an address would see, with the settings on the page, saved or not.

Only staff with the "Manage shipping" permission can open the page.

The app starts with the rules found in the shop's frontend:

| Method | Where | Price | Sent |
| --- | --- | --- | --- |
| پیک شیراز (courier) | Shiraz | free | the same day before 16:00 |
| تحویل حضوری از فروشگاه (pickup) | everywhere | free | ready the same day |
| پست پیشتاز (Pishtaz post) | everywhere except Shiraz | 90,000 toman | 2 to 4 days |

## Addresses

[public/iran-address.js](public/iran-address.js) works in browsers and in Node, with no dependencies. The app serves it, so a shop can load it from `APP_URL/static/iran-address.js`, or copy it. See [docs/connect-your-frontend.md](docs/connect-your-frontend.md).

`normalizeIranAddress(address)` turns:

| Typed | Sent to Saleor |
| --- | --- |
| «فارس», «Fars», «استان فارس», «Fars Province» | «استان فارس» |
| «شيراز» (Arabic letters), «شهر شیراز» | «شیراز» |
| «۷۱۳۴۵-۶۷۸۹۰» | `7134567890` |
| «۰۹۱۷ ۱۲۳ ۴۵۶۷» | `+989171234567` |

When the province is left empty, a town whose name exists in one province only fills it in. The app reads stored addresses the same lenient way, so an address saved without the helper still gets the right methods.

The towns are the 1,353 towns of [ahmadazizi/iran-cities](https://github.com/ahmadazizi/iran-cities) 3.0 (MIT licence, in [data/LICENSE-iran-cities](data/LICENSE-iran-cities)), built from the Statistical Centre of Iran's country divisions of 1399. City districts such as «آبادان ۱» are left out. `npm run places` rebuilds the list from the files in [data](data).

## Run it on this computer

Needs Node.js 24 and Saleor 3.23 or later.

```bash
npm install
cp .env.example .env   # fill it in
npm start
```

Then install the app from the dashboard: Extensions › Add extension › `http://localhost:8011/api/manifest`.

With Saleor's demo data and the rial channel `iran` (made by the payments app's `npm run local-demo`), `npm run local-demo` installs this app and takes Saleor's own shipping methods out of that channel. With `TEST_SHOP=true`, a pretend shop opens at <http://localhost:8011/test-shop>.

When Saleor runs in Docker, `localhost:8011` inside its container is not this computer. Saleor must be able to open `APP_URL`.

| Command | What it does |
| --- | --- |
| `npm test` | Tests the rules, the address helper and the webhook without a network |
| `npm run typecheck` | Checks types |
| `npm run end-to-end` | Runs real checkouts through your local Saleor: Shiraz, Tehran, a Persian-typed address, a price change |

After the app's webhook query changes, remove the app (`node --env-file=.env scripts/reinstall.ts`) and install it again. The saved methods go with it.

## Going live

1. Put the app on a server with HTTPS, and set the values in `.env`. Keep a copy of `SECRET_KEY`: without it the saved methods cannot be read. Keep the folder in `DATA_DIR`.
2. Give Saleor a permanent `RSA_PRIVATE_KEY`, otherwise its signatures change at every restart.
3. In Saleor, take Saleor's own shipping methods out of the rial channel, or buyers see both. Keep the channel's shipping zone with Iran and the warehouse in it: Saleor needs it to find stock.
4. Set Saleor's `CHECKOUT_DELIVERY_OPTIONS_TTL` to `15 minutes`. Saleor keeps the delivery options of a checkout for 24 hours unless its cart or address changes, so «ارسال امروز» would still show after the cut-off.
5. Give products their weights if a method is priced by weight. A product with no weight weighs nothing.
6. Install the app and check the methods with «آزمایش با یک نشانی».

## Limits

- **Draft orders made by staff** in the dashboard cannot use these methods: Saleor asks apps for delivery options for checkouts only.
- **The free-shipping amount** is checked against the goods before promotions, less the voucher. Saleor does not let a shipping app read the final cart total, because working it out could call the app again.
- **Holidays** are not known: only the weekly closed days are. Close the shop's days by hand around Nowruz.
- **Tipax and Tapin** (automatic post labels) need accounts with those services and are not included.
- A buyer who saw «ارسال امروز» just before the cut-off keeps that promise until Saleor renews the options (see step 4 above).

## How it is kept safe

- Every webhook must carry Saleor's signature. The methods travel inside it, encrypted, in the app's private metadata.
- The settings page checks the staff member's token from the dashboard and asks for "Manage shipping".
- Nothing about the buyer is stored or logged. The app sees the province, town, prices and weights of a checkout only.
- Settings that cannot be read give no methods, rather than guessed ones, and the page says so.

## License

[MIT](LICENSE). The town list: MIT, [data/LICENSE-iran-cities](data/LICENSE-iran-cities). The font [Vazirmatn](https://github.com/rastikerdar/vazirmatn): [SIL Open Font License](public/fonts/Vazirmatn-OFL.txt).
