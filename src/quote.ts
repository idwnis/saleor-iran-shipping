/** Which methods a checkout gets, at what price and in how many days. */
import { findCity, findProvince } from "../public/iran-address.js";
import { cityKey, type Method, type Settings } from "./settings.ts";

export interface Order {
  currency: string;
  /** Null until the buyer has given an address. */
  address: { country: string; countryArea: string; city: string } | null;
  /** Price of the goods, in rials. */
  subtotal: number;
  weightKg: number;
}

/** One answer to Saleor, in its own shape. */
export interface Offer {
  id: string;
  name: string;
  amount: number;
  currency: string;
  minimum_delivery_days: number;
  maximum_delivery_days: number;
  description: string;
}

/** Where the address is, in the app's own names; null parts are unknown. */
export function placeOf(address: Order["address"]) {
  if (!address || address.country.toUpperCase() !== "IR") return null;
  let province = findProvince(address.countryArea);
  const town = findCity(address.city, province);
  province ??= town?.province ?? null;
  return { province: province?.name ?? null, city: town && province ? cityKey(province.name, town.city) : null };
}

export function serves(method: Method, place: ReturnType<typeof placeOf>) {
  const { everywhere, provinces, cities, except } = method.places;
  // Before the buyer gives an address, only what serves every town can be promised.
  if (!place) return everywhere && !except.length;
  if (place.city && except.includes(place.city)) return false;
  // A town missing from the list counts as "another town".
  if (everywhere) return true;
  return Boolean((place.province && provinces.includes(place.province)) || (place.city && cities.includes(place.city)));
}

export function priceOf(method: Method, province: string | null, order: Order) {
  const { freeAbove, price } = method;
  if (freeAbove !== null && order.subtotal / 10 >= freeAbove) return 0;
  if (!price.byWeight) return price.toman;
  const own = price.provinces.find((one) => one.province === province) ?? price;
  const furtherKilos = Math.max(0, Math.ceil(order.weightKg - 1e-9) - 1);
  return own.toman + own.perKg * furtherKilos;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];

/** The day of the week and the minute of the day in Iran. */
export function tehranClock(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Tehran",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  );
  return { weekday: WEEKDAYS.indexOf(parts.weekday!), minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** In how many days the parcel leaves: 0 is today. */
export function daysUntilSent(method: Method, now: Date) {
  const { weekday, minute } = tehranClock(now);
  const [hour = 0, minutes = 0] = method.cutoff?.split(":").map(Number) ?? [];
  let wait = method.cutoff && minute >= hour * 60 + minutes ? 1 : 0;
  while (wait < 7 && method.closedDays.includes((weekday + wait) % 7)) wait += 1;
  return { wait, weekday: (weekday + wait) % 7 };
}

function dayNote(method: Method, wait: number, weekday: number) {
  const day = wait === 0 ? "امروز" : wait === 1 ? "فردا" : DAY_NAMES[weekday];
  if (method.kind === "pickup") return `آماده تحویل از ${day}`;
  return `ارسال ${day}`;
}

export function offersFor(settings: Settings, order: Order, now = new Date()): Offer[] {
  if (order.currency !== "IRR") return [];
  const place = placeOf(order.address);
  if (order.address && !place) return [];
  return settings.methods
    .filter((method) => method.enabled && serves(method, place))
    .map((method) => {
      const { wait, weekday } = daysUntilSent(method, now);
      const note = dayNote(method, wait, weekday);
      return {
        id: method.id,
        name: method.name,
        amount: priceOf(method, place?.province ?? null, order) * 10,
        currency: "IRR",
        minimum_delivery_days: wait + method.days.min,
        maximum_delivery_days: wait + method.days.max,
        description: method.description ? `${method.description} • ${note}` : note,
      };
    });
}
