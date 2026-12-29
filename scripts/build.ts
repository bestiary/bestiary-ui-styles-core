import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "lightningcss";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, "..");
const srcDir = join(pkgRoot, "src");
const distDir = join(pkgRoot, "dist");

interface ThemeMediaRule {
    media: string;
    selector: string;
}

interface ThemeSpec {
    file: string;
    selector: string;
    extends?: string;
    media?: string;
    mediaRules?: ThemeMediaRule[];
    colorScheme?: string;
    tokens?: Record<string, string>;
}

interface ResolvedThemeSpec extends ThemeSpec {
    tokens: Record<string, string>;
}

interface AccentSpec {
    h: number;
    c: number;
    inverted?: boolean;
}

interface TokensJson {
    layers: string[];
    default: {
        colorScheme: string;
        parametric: Record<string, string>;
        colors: Record<string, string>;
        surfaces: Record<string, string>;
        borders: Record<string, string>;
        spacing: Record<string, string>;
        radii: Record<string, string>;
        typography: Record<string, string>;
        shadows: Record<string, string>;
        zIndex: Record<string, string>;
        motion: Record<string, string>;
        breakpoints: Record<string, string>;
    };
    accents: Record<string, AccentSpec>;
    radiusPresets: Record<string, Record<string, string>>;
    themes: Record<string, ThemeSpec>;
}

const TOKEN_CATEGORY_LABELS: Array<
    [keyof Omit<TokensJson["default"], "colorScheme" | "breakpoints">, string]
> = [
    ["parametric", "Parametric OKLCH Knob"],
    ["colors", "Semantic Color Token"],
    ["surfaces", "Surface & Text Token"],
    ["borders", "Border & Focus Ring Token"],
    ["spacing", "Spacing Scale Token"],
    ["radii", "Border Radius Token"],
    ["typography", "Typography Token"],
    ["shadows", "Shadow Token"],
    ["zIndex", "Z-Index Layer Token"],
    ["motion", "Motion Token"],
];

const NEUTRAL_TOKENS = new Set([
    "--b-bg-canvas",
    "--b-bg-surface",
    "--b-bg-elevated",
    "--b-bg-sunken",
    "--b-bg-muted",
    "--b-bg-backdrop",
    "--b-text-main",
    "--b-text-muted",
    "--b-text-inverse",
    "--b-border-subtle",
    "--b-border-default",
    "--b-border-strong",
]);

function ensureDir(filePath: string): void {
    mkdirSync(dirname(filePath), { recursive: true });
}

function makePreambles(layers: string[]): { preamble: string; minified: string } {
    return {
        preamble: `@layer ${layers.join(", ")};`,
        minified: `@layer ${layers.join(",")};`,
    };
}

function normalizePreamble(css: string, preamble: string, minifiedPreamble: string): string {
    const trimmed = css.trimStart();
    if (trimmed.startsWith(preamble)) {
        const rest = trimmed.slice(preamble.length).trimStart();
        return rest ? `${preamble}\n${rest}\n` : `${preamble}\n`;
    }
    if (trimmed.startsWith(minifiedPreamble)) {
        const rest = trimmed.slice(minifiedPreamble.length).trimStart();
        return rest ? `${preamble}\n${rest}\n` : `${preamble}\n`;
    }
    return trimmed ? `${preamble}\n${trimmed}\n` : `${preamble}\n`;
}

function assertNoApply(source: string, label: string): void {
    if (/@apply\b/.test(source)) {
        throw new Error(`Forbidden @apply directive found in ${label}`);
    }
}

function validateCss(css: string, filename: string): void {
    const result = transform({
        filename,
        code: Buffer.from(css),
        minify: false,
        errorRecovery: false,
    });
    if (result.warnings.length > 0) {
        const details = result.warnings
            .map((w) => `  - ${w.message} (${w.loc.line}:${w.loc.column})`)
            .join("\n");
        throw new Error(`lightningcss warnings in ${filename}:\n${details}`);
    }
}

function compileAndWriteCss(
    rawCss: string,
    outPath: string,
    preamble: string,
    minifiedPreamble: string
): void {
    const relPath = relative(pkgRoot, outPath);
    assertNoApply(rawCss, relPath);

    const result = transform({
        filename: relPath,
        code: Buffer.from(rawCss),
        minify: true,
        errorRecovery: false,
    });

    if (result.warnings.length > 0) {
        const details = result.warnings
            .map((w) => `  - ${w.message} (${w.loc.line}:${w.loc.column})`)
            .join("\n");
        throw new Error(`lightningcss transform warnings in ${relPath}:\n${details}`);
    }

    const output = normalizePreamble(result.code.toString("utf8"), preamble, minifiedPreamble);
    validateCss(output, relPath);
    ensureDir(outPath);
    writeFileSync(outPath, output, "utf8");
}

function parameterizeNeutralOklch(value: string): string {
    const match = value
        .trim()
        .match(/^oklch\(\s*([\d.]+%)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/i);
    if (!match) return value;

    const [, lightness, chromaStr, , alpha] = match;
    const chroma = Number(chromaStr);
    if (chroma === 0) return value;

    const chromaExpr = `calc(${chromaStr} * var(--b-neutral-c))`;
    return alpha
        ? `oklch(${lightness} ${chromaExpr} var(--b-neutral-h) / ${alpha})`
        : `oklch(${lightness} ${chromaExpr} var(--b-neutral-h))`;
}

function toParametricCssValue(
    tokenName: string,
    staticValue: string,
    mode: "default" | "light" | "dark" | "hc-light" | "hc-dark" | "other"
): string {
    if (tokenName === "--b-primary-c") {
        if (mode === "default" || mode === "light") return "var(--b-brand-c)";
        if (mode === "dark" || mode === "hc-light" || mode === "hc-dark") {
            return "calc(var(--b-brand-c) * 1.05)";
        }
    }

    if (tokenName === "--b-color-primary") {
        return "oklch(var(--b-primary-l) var(--b-primary-c) var(--b-brand-h))";
    }

    if (tokenName === "--b-color-on-primary") {
        if (mode === "default" || mode === "light") {
            return "oklch(var(--b-on-primary-l) var(--b-on-primary-c) var(--b-brand-h))";
        }
        if (mode === "dark") {
            return "oklch(var(--b-on-primary-l) var(--b-on-primary-c) var(--b-brand-h))";
        }
        return staticValue;
    }

    if (
        tokenName === "--b-ring-color" &&
        (mode === "default" || mode === "light" || mode === "dark")
    ) {
        return "var(--b-color-primary)";
    }

    if (tokenName === "--b-font-display") {
        return "var(--b-font-sans)";
    }

    if (tokenName === "--b-shadow" && staticValue !== "none") {
        return "var(--b-shadow-sm)";
    }

    if (
        NEUTRAL_TOKENS.has(tokenName) &&
        (mode === "default" || mode === "light" || mode === "dark")
    ) {
        return parameterizeNeutralOklch(staticValue);
    }

    return staticValue;
}

function generateTokensCss(tokensData: TokensJson): string {
    const lines: string[] = [];
    lines.push("@layer bestiary.tokens {");
    lines.push("    :where(:root) {");
    lines.push(`        color-scheme: ${tokensData.default.colorScheme};`);

    for (const [category] of TOKEN_CATEGORY_LABELS) {
        const group = tokensData.default[category];
        for (const [name, value] of Object.entries(group)) {
            const cssValue = toParametricCssValue(name, value, "default");
            lines.push(`        ${name}: ${cssValue};`);
        }
    }

    lines.push("    }");
    lines.push("}");
    return `${lines.join("\n")}\n`;
}

function formatRuleBlock(selector: string, decls: string[], media?: string): string {
    const indent = media ? "            " : "        ";
    const blockBody = decls.map((d) => `${indent}${d}`).join("\n");

    if (media) {
        return [
            `    @media ${media} {`,
            `        ${selector} {`,
            blockBody,
            "        }",
            "    }",
        ].join("\n");
    }

    return [`    ${selector} {`, blockBody, "    }"].join("\n");
}

function resolveTheme(key: string, themes: Record<string, ThemeSpec>): ResolvedThemeSpec {
    const theme = themes[key];
    if (!theme) {
        throw new Error(`Unknown theme key: ${key}`);
    }
    if (!theme.extends) {
        return {
            ...theme,
            tokens: { ...(theme.tokens ?? {}) },
        };
    }
    const parent = resolveTheme(theme.extends, themes);
    return {
        ...theme,
        colorScheme: theme.colorScheme ?? parent.colorScheme,
        tokens: {
            ...parent.tokens,
            ...(theme.tokens ?? {}),
        },
    };
}

function getThemeMode(themeKey: string): "light" | "dark" | "hc-light" | "hc-dark" | "other" {
    if (themeKey === "light") return "light";
    if (themeKey === "dark" || themeKey === "system") return "dark";
    if (themeKey === "highContrast") return "hc-light";
    if (themeKey === "highContrastDark") return "hc-dark";
    return "other";
}

function generateThemeRule(themeKey: string, theme: ResolvedThemeSpec): string {
    const mode = getThemeMode(themeKey);
    const decls: string[] = [];
    if (theme.colorScheme) {
        decls.push(`color-scheme: ${theme.colorScheme};`);
    }
    for (const [name, value] of Object.entries(theme.tokens)) {
        const cssValue = toParametricCssValue(name, value, mode);
        decls.push(`${name}: ${cssValue};`);
    }

    const blocks: string[] = [formatRuleBlock(theme.selector, decls, theme.media)];
    for (const rule of theme.mediaRules ?? []) {
        blocks.push(formatRuleBlock(rule.selector, decls, rule.media));
    }

    return blocks.join("\n\n");
}

const FORCED_COLORS_RULE = [
    "    @media (forced-colors: active) {",
    "        :where(:root) {",
    "            --b-color-primary: Highlight;",
    "            --b-color-on-primary: HighlightText;",
    "            --b-bg-canvas: Canvas;",
    "            --b-bg-surface: Canvas;",
    "            --b-bg-elevated: Canvas;",
    "            --b-bg-sunken: Canvas;",
    "            --b-bg-muted: Canvas;",
    "            --b-text-main: CanvasText;",
    "            --b-text-muted: CanvasText;",
    "            --b-border-subtle: ButtonBorder;",
    "            --b-border-default: ButtonBorder;",
    "            --b-border-strong: ButtonBorder;",
    "            --b-ring-color: Highlight;",
    "            --b-shadow-xs: none;",
    "            --b-shadow-sm: none;",
    "            --b-shadow: none;",
    "            --b-shadow-md: none;",
    "            --b-shadow-lg: none;",
    "            --b-shadow-xl: none;",
    "        }",
    "    }",
].join("\n");

function generateThemeCss(file: string, themeEntries: Array<[string, ResolvedThemeSpec]>): string {
    const blocks = themeEntries.map(([key, theme]) => generateThemeRule(key, theme));
    if (file === "high-contrast.css") {
        blocks.push(FORCED_COLORS_RULE);
    }
    return `@layer bestiary.theme {\n${blocks.join("\n\n")}\n}\n`;
}

function generateAccentsCss(accents: Record<string, AccentSpec>): string {
    const blocks: string[] = [];

    for (const [name, spec] of Object.entries(accents)) {
        if (spec.inverted) {
            blocks.push(
                formatRuleBlock(`[data-accent="${name}"]`, [
                    `--b-brand-h: ${spec.h};`,
                    `--b-brand-c: ${spec.c};`,
                    "--b-color-primary: oklch(18% 0 0);",
                    "--b-color-on-primary: oklch(100% 0 0);",
                ])
            );
            blocks.push(
                formatRuleBlock(
                    `[data-theme="dark"][data-accent="${name}"], [data-theme="dark"] [data-accent="${name}"]`,
                    ["--b-color-primary: oklch(96% 0 0);", "--b-color-on-primary: oklch(12% 0 0);"]
                )
            );
            blocks.push(
                formatRuleBlock(
                    `:where(:root:not([data-theme]), :root[data-theme="system"])[data-accent="${name}"], :where(:root:not([data-theme]), :root[data-theme="system"]) [data-accent="${name}"]`,
                    ["--b-color-primary: oklch(96% 0 0);", "--b-color-on-primary: oklch(12% 0 0);"],
                    "(prefers-color-scheme: dark)"
                )
            );
            blocks.push(
                formatRuleBlock(
                    `[data-theme="light"][data-accent="${name}"], [data-theme="light"] [data-accent="${name}"]`,
                    ["--b-color-primary: oklch(18% 0 0);", "--b-color-on-primary: oklch(100% 0 0);"]
                )
            );
            blocks.push(
                formatRuleBlock(
                    `[data-contrast="high"][data-accent="${name}"], [data-contrast="high"] [data-accent="${name}"], [data-theme="high-contrast"][data-accent="${name}"]`,
                    ["--b-color-primary: oklch(0% 0 0);", "--b-color-on-primary: oklch(100% 0 0);"]
                )
            );
            blocks.push(
                formatRuleBlock(
                    `[data-theme="dark"][data-contrast="high"][data-accent="${name}"], [data-theme="dark"][data-contrast="high"] [data-accent="${name}"]`,
                    ["--b-color-primary: oklch(100% 0 0);", "--b-color-on-primary: oklch(0% 0 0);"]
                )
            );
            blocks.push(
                formatRuleBlock(
                    `:where(:root:not([data-theme]), :root[data-theme="system"])[data-contrast="high"][data-accent="${name}"], :where(:root:not([data-theme]), :root[data-theme="system"])[data-contrast="high"] [data-accent="${name}"]`,
                    ["--b-color-primary: oklch(100% 0 0);", "--b-color-on-primary: oklch(0% 0 0);"],
                    "(prefers-color-scheme: dark)"
                )
            );
        } else {
            blocks.push(
                formatRuleBlock(`[data-accent="${name}"]`, [
                    `--b-brand-h: ${spec.h};`,
                    `--b-brand-c: ${spec.c};`,
                    "--b-color-primary: oklch(var(--b-primary-l) var(--b-primary-c) var(--b-brand-h));",
                    "--b-color-on-primary: oklch(var(--b-on-primary-l) var(--b-on-primary-c) var(--b-brand-h));",
                ])
            );
        }
    }

    return `@layer bestiary.theme {\n${blocks.join("\n\n")}\n}\n`;
}

function generateRadiusCss(radiusPresets: Record<string, Record<string, string>>): string {
    const blocks: string[] = [];
    for (const [name, tokens] of Object.entries(radiusPresets)) {
        const decls = Object.entries(tokens).map(([k, v]) => `${k}: ${v};`);
        blocks.push(formatRuleBlock(`[data-radius="${name}"]`, decls));
    }
    return `@layer bestiary.theme {\n${blocks.join("\n\n")}\n}\n`;
}

function buildVscodeCustomData(tokensData: TokensJson): void {
    const properties: Array<{ name: string; description: string }> = [];

    for (const [category, label] of TOKEN_CATEGORY_LABELS) {
        const group = tokensData.default[category];
        for (const [name, value] of Object.entries(group)) {
            properties.push({
                name,
                description: `${label}. Default: ${value}`,
            });
        }
    }

    properties.sort((a, b) => a.name.localeCompare(b.name));

    const customData = {
        version: 1.1,
        properties,
    };

    writeFileSync(
        join(distDir, "vscode.css-custom-data.json"),
        `${JSON.stringify(customData, null, 2)}\n`,
        "utf8"
    );
}

function main(): void {
    rmSync(distDir, { recursive: true, force: true });
    mkdirSync(distDir, { recursive: true });

    const tokensRaw = readFileSync(join(srcDir, "tokens.json"), "utf8");
    const tokensData = JSON.parse(tokensRaw) as TokensJson;
    const { preamble, minified } = makePreambles(tokensData.layers);

    // Resolve all themes (including `"extends": "dark"` for `system`)
    const resolvedThemes: Record<string, ResolvedThemeSpec> = {};
    for (const key of Object.keys(tokensData.themes)) {
        resolvedThemes[key] = resolveTheme(key, tokensData.themes);
    }

    const resolvedTokensData = {
        ...tokensData,
        themes: resolvedThemes,
    };

    const layersSrc = readFileSync(join(srcDir, "layers.css"), "utf8");
    const resetSrc = readFileSync(join(srcDir, "reset.css"), "utf8");
    const tokensSrc = generateTokensCss(tokensData);
    const baseSrc = readFileSync(join(srcDir, "base.css"), "utf8");

    let builtCount = 0;

    // 1. Standalone core CSS entries
    compileAndWriteCss(layersSrc, join(distDir, "layers.css"), preamble, minified);
    builtCount++;

    compileAndWriteCss(resetSrc, join(distDir, "reset.css"), preamble, minified);
    builtCount++;

    compileAndWriteCss(tokensSrc, join(distDir, "tokens.css"), preamble, minified);
    builtCount++;

    compileAndWriteCss(baseSrc, join(distDir, "base.css"), preamble, minified);
    builtCount++;

    // 2. Full index bundle (layers + reset + tokens + base)
    const indexSrc = [layersSrc, resetSrc, tokensSrc, baseSrc].join("\n");
    compileAndWriteCss(indexSrc, join(distDir, "index.css"), preamble, minified);
    builtCount++;

    // 3. Built-in themes grouped by output file
    const themesByFile = new Map<string, Array<[string, ResolvedThemeSpec]>>();
    for (const [key, theme] of Object.entries(resolvedThemes)) {
        const list = themesByFile.get(theme.file) ?? [];
        list.push([key, theme]);
        themesByFile.set(theme.file, list);
    }

    const themeCssByFile = new Map<string, string>();
    for (const [file, themeGroup] of themesByFile.entries()) {
        const themeCss = generateThemeCss(file, themeGroup);
        themeCssByFile.set(file, themeCss);
        compileAndWriteCss(themeCss, join(distDir, "themes", file), preamble, minified);
        builtCount++;
    }

    // 4. Aggregated functional themes bundle (light + dark + system + high-contrast + compact)
    const aggregatedOrder = [
        "light.css",
        "dark.css",
        "system.css",
        "high-contrast.css",
        "compact.css",
    ];
    const aggregatedCss = aggregatedOrder
        .map((file) => themeCssByFile.get(file))
        .filter((css): css is string => Boolean(css))
        .join("\n");
    compileAndWriteCss(aggregatedCss, join(distDir, "themes.css"), preamble, minified);
    builtCount++;

    // 5. Accent presets & radius presets
    const accentsCss = generateAccentsCss(tokensData.accents);
    compileAndWriteCss(accentsCss, join(distDir, "themes", "accents.css"), preamble, minified);
    builtCount++;

    const radiusCss = generateRadiusCss(tokensData.radiusPresets);
    compileAndWriteCss(radiusCss, join(distDir, "themes", "radius.css"), preamble, minified);
    builtCount++;

    // 6. Resolved static tokens.json, Node 20.0+-compatible dist/index.js, & VS Code custom data
    writeFileSync(
        join(distDir, "tokens.json"),
        `${JSON.stringify(resolvedTokensData, null, 4)}\n`,
        "utf8"
    );
    const indexJs = [
        `export const BESTIARY_LAYERS = ${JSON.stringify(tokensData.layers)};`,
        `export const LAYER_PREAMBLE = ${JSON.stringify(preamble)};`,
        `export const tokens = ${JSON.stringify(resolvedTokensData, null, 4)};`,
        "",
    ].join("\n");
    writeFileSync(join(distDir, "index.js"), indexJs, "utf8");
    buildVscodeCustomData(tokensData);

    console.log(`Built ${builtCount} CSS entry points + tokens.json + IDE metadata into dist/`);
}

main();
