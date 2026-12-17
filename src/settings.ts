/** The shipping methods the owner sets in the dashboard, and the checks they pass before they are saved. */
import { findCity, findProvince } from "../public/iran-address.js";

export interface ProvincePrice {
  province: string;
  toman: number;
  perKg: number;
}

export interface Method {
  /** Stays the same when the method is renamed, so a checkout keeps its choice. */
  id: string;
  enabled: boolean;
  /** "pickup": the buyer collects the parcel; the note then speaks of collecting, not sending. */
  kind: "send" | "pickup";
  name: string;
  description: string;
  places: {
    everywhere: boolean;
    /** Saleor's province names, such as «استان فارس». */
    provinces: string[];
    /** «استان فارس/شیراز» */
    cities: string[];
    /** Towns left out even when their province or the whole country is served. */
    except: string[];
  };
  price: {
    byWeight: boolean;
    /** The whole price, or the price of the first kilo when byWeight. */
    toman: number;
    /** Each further kilo, started kilos counted whole. */
    perKg: number;
    /** Other prices for some provinces, by weight only. */
    provinces: ProvincePrice[];
  };
  /** Free when the goods cost at least this. */
  freeAbove: number | null;
  days: { min: number; max: number };
  /** "16:00", Iran time: later orders are sent the next open day. */
  cutoff: string | null;
  /** 0 is Sunday, 5 is Friday. Nothing is sent on these days. */
  closedDays: number[];
}

export interface Settings {
  methods: Method[];
}

export class SettingsError extends Error {
  readonly field: string;
  readonly code: string;
  constructor(field: string, code: string) {
    super(`${field}: ${code}`);
    this.field = field;
    this.code = code;
  }
}

export const FRIDAY = 5;
export const MAX_METHODS = 30;
/** Saleor keeps 100 characters of a name and 255 of a description; the app adds a short note about the day. */
export const NAME_LENGTH = 100;
export const DESCRIPTION_LENGTH = 180;
const MAX_TOMAN = 10_000_000_000;

export const cityKey = (province: string, city: string) => `${province}/${city}`;

/** The rules found in the shop's own frontend: free courier in Shiraz, pickup, and Pishtaz post for other towns. */
export function defaultSettings(): Settings {
  const shiraz = cityKey("استان فارس", "شیراز");
  const base = {
    enabled: true,
    places: { everywhere: true, provinces: [], cities: [], except: [] },
    price: { byWeight: false, toman: 0, perKg: 0, provinces: [] },
    freeAbove: null,
    closedDays: [FRIDAY],
  };
  return {
    methods: [
      {
        ...base,
        id: "courier",
        kind: "send",
        name: "پیک شیراز",
        description: "ارسال با پیک فروشگاه در شیراز",
        places: { ...base.places, everywhere: false, cities: [shiraz] },
        days: { min: 0, max: 0 },
        cutoff: "16:00",
      },
      {
        ...base,
        id: "pickup",
        kind: "pickup",
        name: "تحویل حضوری از فروشگاه",
        description: "شیراز، خیابان فرهنگ‌شهر، ساختمان طبیعت، بلوک A، طبقه اول، واحد ۱۴",
        days: { min: 0, max: 0 },
        cutoff: null,
      },
      {
        ...base,
        id: "post",
        kind: "send",
        name: "پست پیشتاز",
        description: "ارسال با پست پیشتاز به سراسر ایران",
        places: { ...base.places, except: [shiraz] },
        price: { ...base.price, toman: 90_000 },
        days: { min: 2, max: 4 },
        cutoff: "16:00",
      },
    ],
  };
}

/* ---------- reading what the dashboard sends ---------- */

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function text(value: unknown, field: string, max: number, required: boolean) {
  if (typeof value !== "string") throw new SettingsError(field, "invalid");
  const clean = value.replace(/\s+/g, " ").trim();
  if (required && !clean) throw new SettingsError(field, "required");
  if (clean.length > max) throw new SettingsError(field, "too_long");
  return clean;
}
function whole(value: unknown, field: string, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new SettingsError(field, "invalid");
  if (value > max) throw new SettingsError(field, "too_big");
  return value;
}
function list(value: unknown, field: string) {
  if (!Array.isArray(value)) throw new SettingsError(field, "invalid");
  return value as unknown[];
}
function province(value: unknown, field: string) {
  const found = typeof value === "string" ? findProvince(value) : null;
  if (!found) throw new SettingsError(field, "unknown_province");
  return found.name;
}
function city(value: unknown, field: string) {
  const [provinceName = "", cityName = ""] = typeof value === "string" ? value.split("/") : [];
  const found = findCity(cityName, provinceName);
  if (!found) throw new SettingsError(field, "unknown_city");
  return cityKey(found.province.name, found.city);
}
const unique = <T>(items: T[]) => [...new Set(items)];

function readMethod(value: unknown, at: string): Method {
  if (!isObject(value)) throw new SettingsError(at, "invalid");
  const { places, price, days } = value;
  if (!isObject(places) || !isObject(price) || !isObject(days)) throw new SettingsError(at, "invalid");
  const id = typeof value.id === "string" && /^[a-z0-9-]{1,40}$/.test(value.id) ? value.id : null;
  if (!id) throw new SettingsError(`${at}.id`, "invalid");
  if (value.kind !== "send" && value.kind !== "pickup") throw new SettingsError(`${at}.kind`, "invalid");

  const method: Method = {
    id,
    enabled: value.enabled === true,
    kind: value.kind,
    name: text(value.name, `${at}.name`, NAME_LENGTH, true),
    description: text(value.description ?? "", `${at}.description`, DESCRIPTION_LENGTH, false),
    places: {
      everywhere: places.everywhere === true,
      provinces: unique(list(places.provinces, `${at}.provinces`).map((one) => province(one, `${at}.provinces`))),
      cities: unique(list(places.cities, `${at}.cities`).map((one) => city(one, `${at}.cities`))),
      except: unique(list(places.except, `${at}.except`).map((one) => city(one, `${at}.except`))),
    },
    price: {
      byWeight: price.byWeight === true,
      toman: whole(price.toman, `${at}.toman`, MAX_TOMAN),
      perKg: price.byWeight === true ? whole(price.perKg, `${at}.perKg`, MAX_TOMAN) : 0,
      provinces: [],
    },
    freeAbove: value.freeAbove === null ? null : whole(value.freeAbove, `${at}.freeAbove`, MAX_TOMAN),
    days: { min: whole(days.min, `${at}.days`, 60), max: whole(days.max, `${at}.days`, 60) },
    cutoff: null,
    closedDays: unique(list(value.closedDays, `${at}.closedDays`).map((day) => whole(day, `${at}.closedDays`, 6))).sort(),
  };
  if (method.price.byWeight) {
    const seen = new Set<string>();
    method.price.provinces = list(price.provinces, `${at}.provincePrices`).map((one, index) => {
      const field = `${at}.provincePrices.${index}`;
      if (!isObject(one)) throw new SettingsError(field, "invalid");
      const name = province(one.province, field);
      if (seen.has(name)) throw new SettingsError(field, "twice");
      seen.add(name);
      return { province: name, toman: whole(one.toman, field, MAX_TOMAN), perKg: whole(one.perKg, field, MAX_TOMAN) };
    });
  }
  if (method.days.min > method.days.max) throw new SettingsError(`${at}.days`, "min_above_max");
  if (method.closedDays.length === 7) throw new SettingsError(`${at}.closedDays`, "always_closed");
  if (value.cutoff !== null && value.cutoff !== undefined && value.cutoff !== "") {
    const match = typeof value.cutoff === "string" ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.cutoff) : null;
    if (!match) throw new SettingsError(`${at}.cutoff`, "invalid");
    method.cutoff = `${match[1]!.padStart(2, "0")}:${match[2]}`;
  }
  const { everywhere, provinces, cities } = method.places;
  if (!everywhere && !provinces.length && !cities.length) throw new SettingsError(`${at}.places`, "no_places");
  return method;
}

/** Checks a whole list of methods from the dashboard. Throws SettingsError at the first wrong field. */
export function readSettings(value: unknown): Settings {
  if (!isObject(value)) throw new SettingsError("methods", "invalid");
  const methods = list(value.methods, "methods").map((one, index) => readMethod(one, `methods.${index}`));
  if (methods.length > MAX_METHODS) throw new SettingsError("methods", "too_many");
  const ids = new Set<string>();
  methods.forEach(({ id }, index) => {
    if (ids.has(id)) throw new SettingsError(`methods.${index}.id`, "twice");
    ids.add(id);
  });
  return { methods };
}

/** Saved settings go through the same checks, so that an old shape cannot slip through. Throws SettingsError. */
export const parseSettings = (saved: string): Settings => readSettings(JSON.parse(saved));
