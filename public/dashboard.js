/** The shipping page inside the Saleor dashboard. The dashboard sends the staff member's token, language and theme. */
import { findCity, findProvince, latinDigits, provinces } from "./iran-address.js";
import { texts } from "./texts.js";

const root = document.documentElement;
const page = document.getElementById("page");
const dashboard = root.dataset.dashboard;
const query = new URLSearchParams(location.search);

let token = "";
let language = "fa";
let t = texts.fa;

/* ---------- small helpers ---------- */

/** Builds an element. Text is always set as text, never as HTML. */
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (name in element && name !== "list") element[name] = value;
    else element.setAttribute(name, value === true ? "" : value);
  }
  element.append(...children.flat(Infinity).filter((child) => child || child === 0));
  return element;
}
const locale = () => (language === "fa" ? "fa-IR" : "en-GB");
const number = (n) => Math.floor(n).toLocaleString(locale());
const toman = (n) => t.rial(number(n));
const wholeNumber = (text) => {
  const digits = latinDigits(text).replace(/[^\d]/g, "");
  return digits === "" ? null : Number(digits);
};
const provinceLabel = (name) => {
  const province = findProvince(name);
  if (!province) return name;
  return language === "fa" ? province.name.replace(/^استان /, "") : province.en;
};
const cityLabel = (key) => {
  const [province, city] = key.split("/");
  return language === "fa" ? `${city}، ${provinceLabel(province)}` : `${city} (${provinceLabel(province)})`;
};

/* ---------- talking to the dashboard ---------- */

const tell = (type, payload) =>
  parent.postMessage({ type, payload: { actionId: crypto.randomUUID(), ...payload } }, dashboard);
const toast = (status, title) => tell("notification", { status, title });

function setLanguage(code) {
  language = code?.toLowerCase().startsWith("fa") ? "fa" : "en";
  t = texts[language];
  root.lang = language;
  root.dir = language === "fa" ? "rtl" : "ltr";
  document.title = t.title;
}
const setTheme = (theme) => (root.dataset.theme = theme?.toLowerCase().includes("dark") ? "dark" : "light");

addEventListener("message", ({ origin, source, data }) => {
  if (origin !== dashboard || source !== parent) return;
  const { type, payload = {} } = data ?? {};
  if (type === "handshake" || type === "tokenRefresh") {
    const isFirst = !token;
    token = payload.token;
    if (isFirst) start();
  } else if (type === "theme") setTheme(payload.theme);
  else if (type === "localeChanged") {
    const before = language;
    setLanguage(payload.locale);
    if (before !== language && token) render();
  }
});

class CallError extends Error {
  constructor(answer) {
    super(answer.code ?? answer.error);
    this.answer = answer;
  }
}
async function call(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({ error: "other" }));
  if (!response.ok) throw new CallError(answer);
  return answer;
}
const errorText = (error) => t.errors[error.message] ?? t.errors.other;

/* ---------- state ---------- */

/** The methods as on the page; saved only with the button. */
let methods = [];
let savedText = "";
let unreadable = false;
/** Which methods are unfolded, so that redrawing does not fold them. */
const opened = new Set();
const isChanged = () => JSON.stringify(methods) !== savedText;

function newMethod() {
  return {
    id: `m-${crypto.randomUUID().slice(0, 8)}`,
    enabled: true,
    kind: "send",
    name: t.newName,
    description: "",
    places: { everywhere: true, provinces: [], cities: [], except: [] },
    price: { byWeight: false, toman: 0, perKg: 0, provinces: [] },
    freeAbove: null,
    days: { min: 1, max: 3 },
    cutoff: null,
    closedDays: [5],
  };
}

/* ---------- form pieces ---------- */

function field({ id, label, hint, wide, control }) {
  const error = h("p", { className: "error", id: `${id}-error`, role: "alert" });
  const note = hint && h("p", { className: "hint", id: `${id}-hint` }, hint);
  control.id = id;
  control.setAttribute("aria-describedby", `${id}-hint ${id}-error`);
  return h("div", { className: wide ? "field wide" : "field" }, h("label", { htmlFor: id }, label), control, note, error);
}
/** A fieldset with its own error line, for groups of checkboxes and lists. */
function group({ id, legend, hint, wide = true, children }) {
  return h(
    "fieldset",
    { className: wide ? "field set wide" : "field set", id: `${id}-set` },
    h("legend", {}, legend),
    children,
    hint && h("p", { className: "hint" }, hint),
    h("p", { className: "error", id: `${id}-error`, role: "alert" }),
  );
}
const toggle = (label, checked, onchange) =>
  h("label", { className: "switch" }, h("input", { type: "checkbox", role: "switch", checked, onchange }), h("span", {}, label));

/** A toman amount shown with separators; empty is null when allowed. */
function amount(value, onchange, allowEmpty = false) {
  const input = h("input", {
    type: "text",
    inputMode: "numeric",
    value: value === null ? "" : number(value),
    onchange: () => {
      const read = wholeNumber(input.value);
      onchange(read === null && !allowEmpty ? 0 : read);
      input.value = read === null ? (allowEmpty ? "" : number(0)) : number(read);
      changed();
    },
  });
  return input;
}
function days(value, onchange) {
  const input = h("input", {
    type: "text",
    inputMode: "numeric",
    value: number(value),
    onchange: () => {
      onchange(wholeNumber(input.value) ?? 0);
      input.value = number(wholeNumber(input.value) ?? 0);
      changed();
    },
  });
  return input;
}
const text = (value, onchange, maxLength) =>
  h("input", { type: "text", value, maxLength, oninput: (event) => (onchange(event.target.value), changed()) });

/** Every town of Iran, for typing ahead. */
function townList() {
  return h(
    "datalist",
    { id: "towns" },
    provinces.flatMap((province) =>
      province.cities.map((city) => h("option", { value: cityLabel(`${province.name}/${city}`) })),
    ),
  );
}
/** Reads «شیراز، فارس», "شیراز (Fars)" or just «شیراز». */
function readTown(typed) {
  const match = /^(.+?)\s*(?:[،,]\s*|\()(.+?)\)?$/.exec(typed.trim());
  const found = (match && findCity(match[1], match[2])) || findCity(typed);
  return found && `${found.province.name}/${found.city}`;
}

function townPicker(id, keys, onchange) {
  const input = h("input", { type: "text", list: "towns", autocomplete: "off", id });
  const error = h("span", { className: "error", role: "alert" });
  const add = () => {
    const key = readTown(input.value);
    if (!key) return void (error.textContent = input.value.trim() ? t.errors.unknown_city : "");
    if (!keys.includes(key)) onchange([...keys, key]);
    render(`${id}`);
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  });
  return h(
    "div",
    { className: "picker" },
    h(
      "ul",
      { className: "chips" },
      keys.map((key) =>
        h(
          "li",
          {},
          cityLabel(key),
          h(
            "button",
            { type: "button", className: "chip-x", "aria-label": t.removeCity(cityLabel(key)), onclick: () => (onchange(keys.filter((one) => one !== key)), render()) },
            "×",
          ),
        ),
      ),
    ),
    h("div", { className: "row" }, input, h("button", { type: "button", className: "btn", onclick: add }, t.add), error),
  );
}

function provinceSelect(value, onchange, id) {
  return h(
    "select",
    { id, onchange: (event) => (onchange(event.target.value), changed()) },
    provinces.map((province) => h("option", { value: province.name, selected: province.name === value }, provinceLabel(province.name))),
  );
}

/* ---------- one method ---------- */

function methodGroup(method, index) {
  const at = `methods.${index}`;
  const set = (change) => (value) => change(value);
  const { places, price } = method;

  const placesPart = [
    h(
      "div",
      { className: "row wide", role: "radiogroup", "aria-label": t.places },
      [true, false].map((everywhere) =>
        h(
          "label",
          { className: "choice" },
          h("input", {
            type: "radio",
            name: `${at}.everywhere`,
            checked: places.everywhere === everywhere,
            onchange: () => ((places.everywhere = everywhere), render()),
          }),
          everywhere ? t.everywhere : t.chosen,
        ),
      ),
    ),
    !places.everywhere &&
      group({
        id: `${at}.provinces`,
        legend: `${t.provinces} (${t.provincesChosen(places.provinces.length)})`,
        children: h(
          "div",
          { className: "checks" },
          provinces.map((province) =>
            h(
              "label",
              {},
              h("input", {
                type: "checkbox",
                checked: places.provinces.includes(province.name),
                onchange: (event) => {
                  places.provinces = event.target.checked
                    ? [...places.provinces, province.name]
                    : places.provinces.filter((one) => one !== province.name);
                  render();
                },
              }),
              provinceLabel(province.name),
            ),
          ),
        ),
      }),
    !places.everywhere &&
      group({
        id: `${at}.cities`,
        legend: t.cities,
        hint: t.citiesHint,
        children: townPicker(`${at}.cities-input`, places.cities, (keys) => (places.cities = keys)),
      }),
    group({
      id: `${at}.except`,
      legend: t.except,
      hint: t.exceptHint,
      children: townPicker(`${at}.except-input`, places.except, (keys) => (places.except = keys)),
    }),
    h("p", { className: "error wide", id: `${at}.places-error`, role: "alert" }),
  ];

  const pricePart = [
    field({
      id: `${at}.priceKind`,
      label: t.price,
      control: h(
        "select",
        { onchange: (event) => ((price.byWeight = event.target.value === "weight"), (price.perKg = 0), (price.provinces = []), render()) },
        ["fixed", "weight"].map((kind) => h("option", { value: kind, selected: (kind === "weight") === price.byWeight }, t.priceKinds[kind])),
      ),
    }),
    field({ id: `${at}.toman`, label: price.byWeight ? t.firstKg : t.toman, control: amount(price.toman, set((v) => (price.toman = v)), false) }),
    price.byWeight && field({ id: `${at}.perKg`, label: t.perKg, control: amount(price.perKg, set((v) => (price.perKg = v)), false) }),
    price.byWeight && h("p", { className: "hint wide" }, t.weightHint),
    price.byWeight &&
      group({
        id: `${at}.provincePrices`,
        legend: t.provincePrices,
        children: [
          price.provinces.map((row, rowIndex) =>
            h(
              "div",
              { className: "row price-row", id: `${at}.provincePrices.${rowIndex}` },
              h("label", {}, h("span", { className: "small" }, t.province), provinceSelect(row.province, (v) => (row.province = v))),
              h("label", {}, h("span", { className: "small" }, t.firstKg), amount(row.toman, (v) => (row.toman = v))),
              h("label", {}, h("span", { className: "small" }, t.perKg), amount(row.perKg, (v) => (row.perKg = v))),
              h("button", { type: "button", className: "btn", onclick: () => ((price.provinces.splice(rowIndex, 1)), render()) }, t.remove),
              h("p", { className: "error", id: `${at}.provincePrices.${rowIndex}-error`, role: "alert" }),
            ),
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn",
              onclick: () => {
                const used = new Set(price.provinces.map((row) => row.province));
                const free = provinces.find((province) => !used.has(province.name));
                if (free) price.provinces.push({ province: free.name, toman: price.toman, perKg: price.perKg });
                render();
              },
            },
            t.addProvincePrice,
          ),
        ],
      }),
    field({
      id: `${at}.freeAbove`,
      label: t.freeAbove,
      hint: t.freeAboveHint,
      control: amount(method.freeAbove, set((v) => (method.freeAbove = v)), true),
    }),
  ];

  const timePart = [
    field({ id: `${at}.days`, label: t.daysMin, hint: t.daysHint, control: days(method.days.min, (v) => (method.days.min = v)) }),
    field({ id: `${at}.daysMax`, label: t.daysMax, control: days(method.days.max, (v) => (method.days.max = v)) }),
    field({
      id: `${at}.cutoff`,
      label: t.cutoff,
      hint: t.cutoffHint,
      control: h("input", {
        type: "time",
        className: "ltr",
        value: method.cutoff ?? "",
        onchange: (event) => ((method.cutoff = event.target.value || null), changed()),
      }),
    }),
    group({
      id: `${at}.closedDays`,
      legend: t.closedDays,
      wide: false,
      children: h(
        "div",
        { className: "checks days" },
        [6, 0, 1, 2, 3, 4, 5].map((day) =>
          h(
            "label",
            {},
            h("input", {
              type: "checkbox",
              checked: method.closedDays.includes(day),
              onchange: (event) => {
                method.closedDays = event.target.checked
                  ? [...method.closedDays, day].sort()
                  : method.closedDays.filter((one) => one !== day);
                changed();
              },
            }),
            t.weekdays[day],
          ),
        ),
      ),
    }),
  ];

  const move = (step) => () => {
    const [moved] = methods.splice(index, 1);
    methods.splice(index + step, 0, moved);
    render();
  };
  return h(
    "details",
    {
      className: "group",
      open: opened.has(method.id),
      ontoggle: ({ target }) => (target.open ? opened.add(method.id) : opened.delete(method.id)),
    },
    h(
      "summary",
      {},
      h("h3", {}, method.name || "—"),
      h("span", { className: `status ${method.enabled ? "good" : "plain"}` }, t.state[method.enabled ? "on" : "off"]),
      h("span", { className: "muted summary-price" }, method.price.byWeight ? t.priceKinds.weight : method.price.toman ? toman(method.price.toman) : t.free),
    ),
    h(
      "div",
      { className: "fields" },
      h(
        "div",
        { className: "row wide" },
        toggle(t.on, method.enabled, (event) => ((method.enabled = event.target.checked), render())),
        h("span", { className: "spacer" }),
        h("button", { type: "button", className: "btn", disabled: index === 0, onclick: move(-1) }, t.up),
        h("button", { type: "button", className: "btn", disabled: index === methods.length - 1, onclick: move(1) }, t.down),
        h(
          "button",
          {
            type: "button",
            className: "btn danger",
            onclick: () => {
              if (!confirm(t.removeConfirm(method.name))) return;
              methods.splice(index, 1);
              render();
            },
          },
          t.remove,
        ),
      ),
      field({ id: `${at}.name`, label: t.name, control: text(method.name, (v) => (method.name = v), 100) }),
      field({
        id: `${at}.kind`,
        label: t.kind,
        control: h(
          "select",
          { onchange: (event) => ((method.kind = event.target.value), changed()) },
          ["send", "pickup"].map((kind) => h("option", { value: kind, selected: method.kind === kind }, t.kinds[kind])),
        ),
      }),
      field({
        id: `${at}.description`,
        label: t.description,
        hint: t.descriptionHint,
        wide: true,
        control: text(method.description, (v) => (method.description = v), 180),
      }),
      h("h4", { className: "wide" }, t.places),
      placesPart,
      h("h4", { className: "wide" }, t.price),
      pricePart,
      h("h4", { className: "wide" }, t.timing),
      timePart,
    ),
  );
}

/* ---------- trying an address ---------- */

const trial = { countryArea: "استان فارس", city: "شیراز", toman: 5_000_000, weightKg: 1 };

function tryPart() {
  const result = h("div", { className: "result", "aria-live": "polite" });
  const city = h("input", { type: "text", value: trial.city, oninput: (event) => (trial.city = event.target.value) });
  const kilos = h("input", {
    type: "text",
    inputMode: "decimal",
    value: String(trial.weightKg),
    oninput: (event) => (trial.weightKg = Number(latinDigits(event.target.value).replace(/[^\d.]/g, "")) || 0),
  });
  const show = async () => {
    try {
      const { offers } = await call("POST", "/api/preview", { settings: { methods }, ...trial });
      result.replaceChildren(
        offers.length
          ? h(
              "table",
              { className: "table" },
              h("thead", {}, h("tr", {}, t.columns.map((name) => h("th", { scope: "col" }, name)))),
              h(
                "tbody",
                {},
                offers.map((offer) =>
                  h(
                    "tr",
                    {},
                    h("td", {}, offer.name),
                    h("td", { className: "amount" }, offer.amount ? toman(offer.amount / 10) : t.free),
                    h("td", {}, t.days(offer.minimum_delivery_days, offer.maximum_delivery_days)),
                    h("td", { className: "muted" }, offer.description),
                  ),
                ),
              ),
            )
          : h("p", { className: "empty" }, t.noOffers),
      );
    } catch (error) {
      if (error.answer?.field) showError(error.answer);
      result.replaceChildren(h("p", { className: "notice bad" }, t.errors[error.message] ?? errorText(error)));
    }
  };
  return h(
    "section",
    { className: "part try" },
    h("h2", {}, t.tryTitle),
    h("p", { className: "hint" }, t.tryHint),
    h(
      "div",
      { className: "fields four" },
      field({ id: "try.province", label: t.province, control: provinceSelect(trial.countryArea, (v) => (trial.countryArea = v)) }),
      field({ id: "try.city", label: t.city, control: city }),
      field({ id: "try.toman", label: t.cartAmount, control: amount(trial.toman, (v) => (trial.toman = v)) }),
      field({ id: "try.weight", label: t.weight, control: kilos }),
    ),
    h("div", { className: "row" }, h("button", { type: "button", className: "btn", onclick: show }, t.show)),
    result,
  );
}

/* ---------- errors from saving ---------- */

function showError({ field: name, code }) {
  const [, index] = name.split(".");
  const method = methods[Number(index)];
  if (method) opened.add(method.id);
  render();
  const box = document.getElementById(`${name}-error`);
  if (!box) return toast("error", t.errors[code] ?? t.errors.other);
  box.textContent = t.errors[code] ?? t.errors.other;
  const control = document.getElementById(name) ?? document.getElementById(`${name}-set`);
  control?.setAttribute("aria-invalid", "true");
  (control?.matches("input, select, textarea") ? control : control?.querySelector("input, select"))?.focus();
  control?.scrollIntoView({ block: "center" });
}

/* ---------- drawing ---------- */

let unsavedNote;

function changed() {
  if (unsavedNote) unsavedNote.hidden = !isChanged();
}

/** Redraws the page from the state, keeping the scroll and, when given, the focus. */
function render(focusId) {
  const scroll = scrollY;
  const save = h("button", { type: "submit", className: "btn primary" }, t.save);
  unsavedNote = h("span", { className: "muted", hidden: !isChanged() }, t.unsaved);
  const form = h(
    "form",
    {
      noValidate: true,
      onsubmit: async (event) => {
        event.preventDefault();
        save.disabled = true;
        save.textContent = t.saving;
        try {
          methods = (await call("PUT", "/api/settings", { methods })).methods;
          savedText = JSON.stringify(methods);
          unreadable = false;
          toast("success", t.saved);
          render();
        } catch (error) {
          save.disabled = false;
          save.textContent = t.save;
          if (error.answer?.field) showError(error.answer);
          else toast("error", errorText(error));
        }
      },
    },
    h(
      "section",
      { className: "part" },
      methods.map(methodGroup),
      h(
        "div",
        { className: "row add-row" },
        h(
          "button",
          {
            type: "button",
            className: "btn",
            onclick: () => {
              const method = newMethod();
              methods.push(method);
              opened.add(method.id);
              render(`methods.${methods.length - 1}.name`);
            },
          },
          `+ ${t.newMethod}`,
        ),
      ),
    ),
    h("div", { className: "save-bar" }, save, unsavedNote),
  );
  page.replaceChildren(
    h(
      "div",
      { className: "page" },
      h("h2", { className: "title" }, t.title),
      h("p", { className: "hint intro" }, t.intro),
      unreadable && h("p", { className: "notice bad", role: "alert" }, t.unreadable),
      form,
      tryPart(),
      townList(),
    ),
  );
  scrollTo(0, scroll);
  if (focusId) document.getElementById(focusId)?.focus();
}

async function start() {
  page.replaceChildren(h("p", { className: "page muted" }, t.loading));
  try {
    const saved = await call("GET", "/api/settings");
    methods = saved.methods;
    unreadable = Boolean(saved.unreadable);
    savedText = unreadable ? "" : JSON.stringify(methods);
    render();
  } catch (error) {
    page.replaceChildren(
      h(
        "div",
        { className: "page" },
        h("p", { className: "notice bad", role: "alert" }, errorText(error)),
        h("button", { type: "button", className: "btn more", onclick: start }, t.retry),
      ),
    );
  }
}

addEventListener("beforeunload", (event) => {
  if (isChanged()) event.preventDefault();
});

setTheme(query.get("theme"));
setLanguage(query.get("locale") ?? "fa");
if (parent === window) page.replaceChildren(h("p", { className: "page muted" }, t.errors.outside));
else tell("notifyReady", {});
