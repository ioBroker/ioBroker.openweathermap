# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run npm            # install root + src-widgets + src-admin + src-webcomponents deps (widgets need `npm i -f`)
npm run tsc            # compile the backend: src/main.ts -> main.js (tsconfig.build.json)
npm run build          # tsc + `node tasks.ts` (widget -> widgets/, admin -> admin/custom/, web component -> admin/webcomponents/)
npm run build:wc       # only the web component (`node tasks.ts --wc`)
npm run lint           # eslint for root, src-widgets, src-admin and src-webcomponents (each has its own config)
npm test               # test:unit + test:package
npm run test:integration   # starts a real js-controller instance
npm run test-gui       # test/widgets.gui.js, needs a built widget (npm run build first)
```

Single test file / single case:

```bash
npx mocha test/unit --exit
npx mocha test/package --exit --grep "The version matches"
```

`tasks.ts` is run by Node directly (type stripping, hence `engines.node >= 22.19`) - there is no
compile step and no `tsx`. It must therefore stay erasable CommonJS: `require` instead of `import`,
no `enum`/`namespace`/`import x = require()`.

Partial builds (`tasks.ts` steps, useful when only one of the two frontends changed):

```bash
node tasks.ts --0-clean       # rm src-widgets/build + widgets/
node tasks.ts --1-npm         # npm i in src-widgets
node tasks.ts --2-build       # vite build
node tasks.ts --3-copy        # copy src-widgets/build -> widgets/openweathermap/

node tasks.ts --4-clean-admin # rm src-admin/build + admin/custom/
node tasks.ts --5-npm-admin   # npm i in src-admin
node tasks.ts --6-build-admin # vite build
node tasks.ts --7-copy-admin  # copy src-admin/build -> admin/custom/ (+ generate its i18n)

node tasks.ts --wc            # web component: clean, npm i if missing, vite build, copy -> admin/webcomponents/
```

Widget dev server: `cd src-widgets && npm start` (vite, port 4173). The admin component has no dev
server — iterate on the weather UI in the widget dev server, then rerun steps 6/7.

## Architecture

Four independent builds live in this repo:

1. **Backend adapter** — `src/main.ts`, compiled by `npm run tsc` to `outDir` from `tsconfig.build.json`. Never edit the compiled JS: contributors regularly send PRs against it, and those changes have to be ported into `src/main.ts` and recompiled, not merged as-is. (The output location is mid-migration from the repo root to `build/`; `package.json` `main`/`files` still name `main.js` and need to follow.)
2. **vis-2 widget** — `src-widgets/` → `widgets/openweathermap/` (via `node tasks.ts`).
3. **Admin jsonConfig component** — `src-admin/` → `admin/custom/` (via `node tasks.ts`). See *Admin weather preview* below.
4. **Web component** — `src-webcomponents/` → `admin/webcomponents/` (via `node tasks.ts` or `--wc`). See *Web component* below.

### io-package.json drives the backend

`io-package.json` `instanceObjects` is not just object metadata, it is the extraction schema. Per state:

- `native.path` — dot path into the OpenWeatherMap JSON response (e.g. `main.feels_like`)
- `native.type` — `current` (from `/data/2.5/weather`) or `forecast` (from `/data/2.5/forecast`)
- `native.metric` / `native.imperial` — unit per unit system; `checkUnits()` rewrites `common.unit` at runtime

At startup `onReady()` calls `getStatesOf('forecast')` and splits the *existing* objects into `currentIds` / `forecastIds`, then `extractValues()` walks each `native.path`. **Adding a plain API value = adding an instanceObject; no code change.** Only derived values need code in `main.ts`: `precipitation` (rain+snow), `precipitationChance` (`pop` 0..1 → %), the `icon` URL, `date`/`sunrise`/`sunset` (s → ms), `day`/`day_short` (localized weekday from `date`), `windDirectionText`.

Only `forecast.day0.*` objects exist in `io-package.json`. `forecast.day1..N` and `forecast.periodN` objects are **cloned at runtime** in `processTasks()` from the matching day0 object, rewriting the trailing `.0` in `common.role` to `.N`. A new forecast state therefore only has to be declared once, under `day0`.

### Forecast aggregation

The API returns 3-hour periods; `parseForecast()` groups them by calendar day and `calculateAverage()` reduces each group:

- averaged: clouds, humidity, pressure, visibility, windDirection
- extremes: `precipitationChance` (max), `temperatureMin` (min), `temperatureMax` (max), `temperatureFeel` (min), `windSpeed` (max)
- **summed, deliberately not averaged**: `precipitationRain`, `precipitationSnow` (they `continue` past the division loop)
- taken from the first period after 12:00, with the last period as fallback: icon, state, title, date, day, day_short, windDirectionText

### Forecast series

`src/forecastSeries.ts` converts the same answer into the common format for forecasts (`Forecast` of adapter-core, states
`forecast.series.*`, created by `setForecast()`). `dt` has two meanings there: temperature, wind and clouds are the
values at this moment, rain and snow are the amount of the 3 hours **before** it.

### Runtime model

Scheduled adapter (cron): one fetch, then `end()` terminates the instance. On first start a default schedule (`11 * * * *` / `*/15 * * * *`) is rewritten to a random minute and the instance restarts, plus a random 0-30 s delay — both spread API load across users, so don't "simplify" them away.

`config.location` starting with `file:` reads a local JSON instead of calling the API (fixtures in `test/lib/current.json`, `forecast.json`).

### Widget

Module federation build via `defineVisWidgetConfig` (`src-widgets/vite.config.ts`), exposing `./Weather` and `./translations`. `src-widgets/src/Weather.tsx` is the vis-2 wrapper class — `getWidgetInfo()` declares `visAttrs` (the widget's config UI) and the widget subscribes to `openweathermap.<instance>.forecast.*`. The rendering lives in `src-widgets/src/react-weather/` (`Weather.tsx` + `Dialog/WeatherDialog.tsx`, SCSS modules, inline SVG icon components).

### Admin weather preview

`admin/jsonConfig.json` embeds the very same rendering as a `"type": "custom"` item, so the instance
config shows a live preview of what the vis-2 widget will look like. `src-admin/` is a second module
federation build (name `ConfigCustomOpenWeatherMapSet`, entry `customComponents.js`, exposing
`./Components`); `src-admin/src/ConfigWeather.tsx` is a `ConfigGeneric` subclass that renders
`src-widgets/src/react-weather/Weather` with `oContext.socket` / `oContext.instance` / `oContext.theme`.

Consequences of that shared import:

- `react-weather/*` must stay free of vis-2 specifics. It takes an `IobTheme`, **not** a `VisTheme`
  (`VisTheme extends IobTheme`, so the widget still passes its own theme unchanged).
- The shared files live next to `src-widgets/node_modules`, so `src-admin/vite.config.ts` needs
  `resolve.dedupe` for react/emotion/MUI/`@iobroker/gui-components` — otherwise their bare imports
  resolve to that second copy and the federation `shared` singletons miss.
- `guiApi: 2` in `jsonConfig.json` must match the component library generation
  (`@iobroker/gui-components` 10 = React 19 / MUI 9). Admin refuses to start a mismatched component.
- The bundle carries its own fallback copy of `@iobroker/gui-components`, so **rebuild after every
  library update** — a stale build renders raw translation keys.

### Web component

`<iob-openweathermap-weather>` (`@iobroker/web-components`) shows the same weather in Aura, admin, ioBroker.devices
and every other host; `common.webComponents` in `io-package.json` lists its manifest
`webcomponents/openweathermap-weather.json`. Like `widgets/` and `admin/custom/`, the output is not committed - it is
built by `prepublishOnly`.

- Plain React 19 + CSS in a shadow root, no MUI/emotion/gui-components: React comes from the host
  (`lib/esm/react-19.js`, `REACT_SPECIFIERS` external in `src-webcomponents/vite.config.ts`), so the module is one
  file. The weather icons of `src-widgets/src/react-weather/iconsWeather/` are compiled in (`?raw`).
- It reads the same states as the widget and writes none; units come from the objects of `forecast.current.*`,
  the decimal separator from `system.config`. A click emits `openweathermap-weather-click` and then opens the
  details via `openDialog()`.
- The build writes the manifest from `src-webcomponents/src/manifest.ts` and fails if `checkManifest()` rejects it. Its `name` is the
  word `weather` of `src-widgets/src/i18n/` - the label of the vis-2 widget - so vis-2 offers only its native widget.
  The labels and the words the element shows come from the same dictionary (picked at build time into
  `__OWM_WORDS__`); only the words the widget lacks live in `src-webcomponents/src/i18n.ts`.

## Translations

Five separate places, all eleven languages (`en de ru pt nl fr it es pl uk zh-cn`) must be kept in sync — Weblate translates them:

- `admin/i18n/*.json` — labels for `admin/jsonConfig.json` (which sets `"i18n": true`). **The key is the literal English string used in `jsonConfig.json`** — a label that does not match a key verbatim silently stays untranslated. The admin preview component uses this dictionary too, for its own strings.
- `src-widgets/src/i18n/*.json` — widget labels, re-exported through `src-widgets/src/translations.ts`. `admin/custom/i18n/*.json` is **generated** from these by `buildAdminI18n()` in `tasks.ts` — never edit it by hand. vis-2 prefixes widget keys with the widget set name (`translations.prefix`), which is why the shared components ask for `openweathermap_<key>` and the generator bakes that prefix in.
- `src-webcomponents/src/i18n.ts` and `src-webcomponents/src/manifest.ts` — the few words of the web component the widget dictionary lacks
- `io-package.json` — `common.news` (one entry per released version), `common.titleLang`, `common.desc`
- `README.md` changelog must carry the same version entry as `common.news`; `@alcalzone/release-script` keeps them aligned

`common.name` of `instanceObjects` is plain English by convention here (all 45 states), not a translation object.

`angleToDirectionString()` in `src/main.ts` holds per-language compass abbreviations (all eleven languages are covered; anything else falls back to the English list).
