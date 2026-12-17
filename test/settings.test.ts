import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSettings, readSettings, SettingsError } from "../src/settings.ts";

const copy = () => JSON.parse(JSON.stringify(defaultSettings()));
const refuses = (change: (settings: any) => void, field: string, code: string) => {
  const settings = copy();
  change(settings);
  assert.throws(
    () => readSettings(settings),
    (error: unknown) => error instanceof SettingsError && error.field === field && error.code === code,
    `${field} ${code}`,
  );
};

test("the starting methods pass their own checks", () => {
  assert.deepEqual(readSettings(copy()), defaultSettings());
});

test("names of places are turned into Saleor's own", () => {
  const settings = copy();
  settings.methods[2].places = { everywhere: false, provinces: ["Fars", "بوشهر"], cities: ["تهران/تهران"], except: ["فارس/شيراز"] };
  assert.deepEqual(readSettings(settings).methods[2]!.places, {
    everywhere: false,
    provinces: ["استان فارس", "استان بوشهر"],
    cities: ["استان تهران/تهران"],
    except: ["استان فارس/شیراز"],
  });
});

test("wrong settings are refused with the field to fix", () => {
  refuses((s) => (s.methods[0].name = "  "), "methods.0.name", "required");
  refuses((s) => (s.methods[0].name = "x".repeat(101)), "methods.0.name", "too_long");
  refuses((s) => (s.methods[2].price.toman = -1), "methods.2.toman", "invalid");
  refuses((s) => (s.methods[2].price.toman = 1.5), "methods.2.toman", "invalid");
  refuses((s) => (s.methods[2].days = { min: 5, max: 2 }), "methods.2.days", "min_above_max");
  refuses((s) => (s.methods[0].cutoff = "25:00"), "methods.0.cutoff", "invalid");
  refuses((s) => (s.methods[0].closedDays = [0, 1, 2, 3, 4, 5, 6]), "methods.0.closedDays", "always_closed");
  refuses((s) => (s.methods[0].places.cities = ["استان تهران/شیراز"]), "methods.0.cities", "unknown_city");
  refuses((s) => (s.methods[0].places = { everywhere: false, provinces: [], cities: [], except: [] }), "methods.0.places", "no_places");
  refuses((s) => (s.methods[1].id = "courier"), "methods.1.id", "twice");
  refuses((s) => (s.methods[1].id = "Not An Id"), "methods.1.id", "invalid");
  refuses(
    (s) => (s.methods[2].price = { byWeight: true, toman: 1, perKg: 1, provinces: [{ province: "قم", toman: 1, perKg: 1 }, { province: "Qom", toman: 2, perKg: 2 }] }),
    "methods.2.provincePrices.1",
    "twice",
  );
});

test("a cut-off like 9:30 is kept as 09:30, and an empty one means none", () => {
  const settings = copy();
  settings.methods[0].cutoff = "9:30";
  settings.methods[2].cutoff = "";
  const read = readSettings(settings);
  assert.equal(read.methods[0]!.cutoff, "09:30");
  assert.equal(read.methods[2]!.cutoff, null);
});
