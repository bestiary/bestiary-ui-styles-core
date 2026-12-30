# `@bestiary-ui/styles-core`

Zero-dependency, framework-agnostic modern CSS foundation — Cascade Layers (`@layer`), modern reset, 87 WCAG AA/AAA-verified parametric OKLCH design tokens (`--b-*`), and an opt-in 5-axis theme system (~4.5 KB gzip). Works standalone in any HTML/CSS/JS, SSR, or frontend framework project (Vue, React, Svelte, Astro, Angular, etc.).

## What's Included

- **Cascade Layers (`layers.css`)**: Canonical `@layer bestiary.reset, bestiary.tokens, bestiary.theme, bestiary.base, bestiary.components, bestiary.utilities;` preamble prepended to every emitted CSS entry.
- **Unified Modern Reset (`reset.css`)**: Clean preflight inside `@layer bestiary.reset` with IACVT-safe border fallback preserving native HTML semantics.
- **Parametric OKLCH Design Tokens (`tokens.json` & `tokens.css`)**: WCAG AA/AAA-verified OKLCH Theme Tokens (`--b-*`) declared on `:where(:root)` (zero specificity) inside `@layer bestiary.tokens`. Compatible with Chrome 111 / Safari 16.4 / Firefox 113 (no `light-dark()` or relative color syntax). `dist/tokens.json` stores resolved static `oklch(...)` values for tooling and IDE color swatches.
- **Base Styles (`base.css`)**: Typography defaults, `:focus-visible` ring, `::selection`, `prefers-reduced-motion`, and `@media print` inside `@layer bestiary.base`.
- **5-Axis Theme System (`themes.css`, `themes/accents.css`, `themes/radius.css`, `themes/*.css`)**:
  1. `data-theme`: `light` | `dark` | `system`
  2. `data-accent`: `emerald` (default) | `blue` | `indigo` | `mono` | `amber` | `rose`
  3. `data-contrast`: `normal` (OS opt-out) | `high` (Light & Dark WCAG AAA ≥7.0:1 + `prefers-contrast: more` + `forced-colors: active`)
  4. `data-density`: `normal` | `compact` (scales `--b-space-unit` & typography without altering radii)
  5. `data-radius`: `sharp` | `default` | `round`
- **IDE Autocomplete (Zero Plugins)**: `web-types.json` (automatic in WebStorm / JetBrains IDEs) + `vscode.css-custom-data.json` & `vscode.html-custom-data.json` (VS Code) for all 87 `--b-*` custom properties and 5 `data-*` theme attributes.
- **TypeScript Exports**: `BESTIARY_LAYERS`, `LAYER_PREAMBLE`, `tokens`, `ThemeName`, `AccentName`, `ContrastName`, `DensityName`, `RadiusName`, `TokenName`, `BreakpointName`.

## Install

```bash
npm install @bestiary-ui/styles-core
# or
pnpm add @bestiary-ui/styles-core
# or
yarn add @bestiary-ui/styles-core
```

> Works with any bundler (Vite, Webpack, Parcel, Rollup, LightningCSS), PostCSS, or directly via `<link rel="stylesheet">` in plain HTML. Also installed automatically when using `@bestiary-ui/styles` or `@bestiary-ui/styles-utils`.

## Quick Start

```css
/* 1. Core foundation (layers + reset + tokens + base) */
@import "@bestiary-ui/styles-core/index.css";

/* 2. All functional theme modes (light, dark, system, high-contrast, compact) */
@import "@bestiary-ui/styles-core/themes.css";

/* 3. Optional accent & radius presets */
@import "@bestiary-ui/styles-core/themes/accents.css";
@import "@bestiary-ui/styles-core/themes/radius.css";
```

Individual files can also be imported separately (`layers.css`, `reset.css`, `tokens.css`, `base.css`, `themes/light.css`, `themes/dark.css`, `themes/system.css`, `themes/high-contrast.css`, `themes/compact.css`).

## CDN (No Build Step)

```html
<!-- Core foundation -->
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@bestiary-ui/styles-core@1/dist/index.css" />

<!-- Optional: built-in themes, accents & radius presets -->
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@bestiary-ui/styles-core@1/dist/themes.css" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@bestiary-ui/styles-core@1/dist/themes/accents.css" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@bestiary-ui/styles-core@1/dist/themes/radius.css" />
```

*(Also available via `https://unpkg.com/@bestiary-ui/styles-core@1/dist/index.css`.)*

## 5 Orthogonal Theme Axes

All 5 axes are independent and can be combined freely on `<html>` or any subtree (e.g. `<section data-theme="light">` inside a dark page):

```html
<html data-theme="dark" data-accent="indigo" data-contrast="high" data-density="compact" data-radius="sharp">
```

- `data-theme="light"` provides an explicit light reset for light islands inside dark pages.
- `system` (`data-theme="system"` or omitted `data-theme`) + `data-contrast="high"` automatically switches to the dark WCAG AAA palette under `@media (prefers-color-scheme: dark)`.
- `high-contrast.css` also honors OS-level `@media (prefers-contrast: more)` and `@media (forced-colors: active)`. `data-contrast="normal"` acts as an OS `prefers-contrast: more` opt-out; to reset back to normal contrast inside an explicit `data-contrast="high"` ancestor, set both `data-theme="light"` (or `"dark"`) and `data-contrast="normal"`.

## Rebrand in 2 Variables

Because `--b-color-primary` and neutral surfaces derive from parametric OKLCH knobs, you can rebrand an entire app across light, dark, system, and high-contrast modes with just 2 CSS variables inside `@layer bestiary.tokens` (so `[data-accent]` presets continue to work):

```css
@layer bestiary.tokens {
    :root {
        --b-brand-h: 255;    /* Brand hue (0–360) */
        --b-brand-c: 0.16;   /* Brand chroma */
    }
}
```

You can also tint neutrals via `--b-neutral-h` (default `260`) and `--b-neutral-c` (default `1`, set to `0` for pure achromatic grays).

### Fully Custom 1-File Theme (Zero Built-in Themes)

Built-in themes (`themes.css`, `themes/*.css`) are **100% opt-in** and are not bundled into `index.css`. If you only want your own custom light/dark theme with zero bytes of built-in themes, simply omit `themes*.css` and import your own theme file:

```css
@import "@bestiary-ui/styles-core/index.css";
@import "./my-theme.css"; /* defines your own :root and [data-theme="dark"] inside @layer bestiary.theme */
```

## Zero-FOUC Setup

Place `<meta name="color-scheme">` and a tiny blocking inline script in `<head>` before stylesheets to eliminate flash of unthemed content:

```html
<meta name="color-scheme" content="light dark" />
<script>
    (() => {
        let t = "system";
        try {
            t = localStorage.getItem("b-theme") || "system";
        } catch {}
        document.documentElement.dataset.theme = t;
    })();
</script>
```

## IDE Autocomplete

- **WebStorm / PhpStorm / IntelliJ IDEA:** works **automatically** out of the box via `"web-types": "./dist/web-types.json"` (autocompletes all 5 `data-*` theme attributes & their values in HTML/Vue/JSX, plus all 87 `--b-*` CSS custom properties).
- **VS Code / Cursor:** add to `.vscode/settings.json`:
  ```json
  {
      "css.customData": ["./node_modules/@bestiary-ui/styles-core/dist/vscode.css-custom-data.json"],
      "html.customData": ["./node_modules/@bestiary-ui/styles-core/dist/vscode.html-custom-data.json"]
  }
  ```

## Note for `postcss-import@16` Users

`postcss-import@16` does not read `package.json#exports` subpath mappings. When bundling CSS with `postcss-import`, either import via the `dist/` path directly:

```css
@import "@bestiary-ui/styles-core/dist/index.css";
@import "@bestiary-ui/styles-core/dist/themes.css";
```

or configure a custom `resolve` hook using Node's `require.resolve` (or `createRequire(import.meta.url).resolve`).

## TypeScript / JSON

```ts
import {
    BESTIARY_LAYERS,
    LAYER_PREAMBLE,
    tokens,
    type ThemeName,
    type AccentName,
    type TokenName,
} from "@bestiary-ui/styles-core";
```

## License

MIT
