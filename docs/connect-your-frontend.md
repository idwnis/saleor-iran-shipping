# Connecting your shop

Your frontend does two things: it tidies the address before sending it to Saleor, and it shows the delivery options Saleor returns. The prices and rules stay in the dashboard, so remove them from the frontend's own settings (for example `shippingMethods` and `SAME_DAY_CUTOFF_HOUR` in `src/config.ts`).

## 1. Get the helper

Copy [public/iran-address.js](../public/iran-address.js), [public/iran-places.js](../public/iran-places.js) and [public/iran-address.d.ts](../public/iran-address.d.ts) into your project, or load them from the app:

```js
import { normalizeIranAddress, provinces, findCity } from "https://shipping.example.ir/static/iran-address.js";
```

Copying is better for a site that builds its pages ahead: the list does not change often, and the shop then does not depend on the app being up to show its form.

## 2. Province and town menus

```js
import { provinces } from "./iran-address.js";

// Province menu: show "فارس", send "استان فارس".
const provinceOptions = provinces.map((p) => ({ value: p.name, label: p.name.replace(/^استان /, "") }));

// Town menu for the chosen province.
const townOptions = (provinceName) => provinces.find((p) => p.name === provinceName)?.cities ?? [];
```

Let buyers type a town that is not on the list: villages and new towns are missing. The app counts them as "another town" of their province.

## 3. Tidy before every address mutation

```js
import { normalizeIranAddress } from "./iran-address.js";

const address = normalizeIranAddress({
  firstName, lastName, phone, streetAddress1, city, countryArea, postalCode, country: "IR",
});

await saleor(`mutation($id: ID!, $address: AddressInput!) {
  checkoutShippingAddressUpdate(id: $id, shippingAddress: $address) { errors { field code } }
}`, { id: checkoutId, address });
```

Do the same for `checkoutCreate`, `checkoutBillingAddressUpdate`, `accountAddressCreate` and `accountAddressUpdate`. Addresses of other countries come back unchanged.

## 4. Show the delivery options

```graphql
query($id: ID!) {
  checkout(id: $id) {
    shippingMethods {
      id name description
      price { amount currency }
      minimumDeliveryDays maximumDeliveryDays
    }
  }
}
```

`description` already ends with the sending day («ارسال امروز», «ارسال فردا»). Prices are in rials: divide by 10 for toman. Choose one with `checkoutDeliveryMethodUpdate(id, deliveryMethodId)`.

The list changes when the address or the cart changes, so read it again after either.
