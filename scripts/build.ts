import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Features, transform } from "lightningcss";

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

const CSS_TARGETS = {
    chrome: 111 << 16,
    safari: (16 << 16) | (4 << 8),
    firefox: 113 << 16,
};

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
        targets: CSS_TARGETS,
        exclude: Features.LightDark,
        minify: true,
        errorRecovery: false,
    });

    if (result.warnings.length > 0) {
        const details = result.warnings
            .map((w) => `  - ${w.message} (${w.loc.line}:${w.loc.column})`)
            .join("\n");
        throw new Error(`lightningcss transform warnings in ${relPath}:\n${details}`);
    }

    const output = normalizePreamble(
        Buffer.from(result.code).toString("utf8"),
        preamble,
        minifiedPreamble
    );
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

const UNIFIED_PRIMARY_EXPR =
    "oklch(calc(var(--b-primary-l) * (1 - var(--b-is-mono)) + var(--b-mono-primary-l) * var(--b-is-mono)) calc(var(--b-brand-c) * var(--b-primary-c-scale) * (1 - var(--b-is-mono))) var(--b-brand-h))";
const UNIFIED_ON_PRIMARY_EXPR =
    "oklch(calc(var(--b-on-primary-l) * (1 - var(--b-is-mono)) + var(--b-mono-on-primary-l) * var(--b-is-mono)) calc(var(--b-on-primary-c) * (1 - var(--b-is-mono))) var(--b-brand-h))";

function toParametricCssValue(
    tokenName: string,
    staticValue: string,
    mode: "default" | "light" | "dark" | "hc-light" | "hc-dark" | "other"
): string {
    if (tokenName === "--b-color-primary") {
        return UNIFIED_PRIMARY_EXPR;
    }

    if (tokenName === "--b-color-on-primary") {
        return UNIFIED_ON_PRIMARY_EXPR;
    }

    if (tokenName === "--b-ring-color") {
        return "var(--b-hc-ring-color, var(--b-color-primary))";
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
    lines.push("        --b-hc-ring-color: initial;");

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
    if (mode === "light" || mode === "dark") {
        decls.push("--b-hc-ring-color: initial;");
        decls.push("--b-border-width: 1px;");
        decls.push("--b-ring-width: 2px;");
    } else if (mode === "hc-light") {
        decls.push("--b-hc-ring-color: oklch(0% 0 0);");
    } else if (mode === "hc-dark") {
        decls.push("--b-hc-ring-color: oklch(100% 0 0);");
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
    "        :root,",
    "        [data-theme],",
    "        [data-contrast],",
    "        [data-accent] {",
    "            --b-color-primary: Highlight !important;",
    "            --b-color-on-primary: HighlightText !important;",
    "            --b-bg-canvas: Canvas !important;",
    "            --b-bg-surface: Canvas !important;",
    "            --b-bg-elevated: Canvas !important;",
    "            --b-bg-sunken: Canvas !important;",
    "            --b-bg-muted: Canvas !important;",
    "            --b-text-main: CanvasText !important;",
    "            --b-text-muted: CanvasText !important;",
    "            --b-border-subtle: ButtonBorder !important;",
    "            --b-border-default: ButtonBorder !important;",
    "            --b-border-strong: ButtonBorder !important;",
    "            --b-ring-color: Highlight !important;",
    "            --b-shadow-xs: none !important;",
    "            --b-shadow-sm: none !important;",
    "            --b-shadow: none !important;",
    "            --b-shadow-md: none !important;",
    "            --b-shadow-lg: none !important;",
    "            --b-shadow-xl: none !important;",
    "        }",
    "    }",
].join("\n");

const CONTRAST_NORMAL_RULE = formatRuleBlock('[data-contrast="normal"]', [
    "--b-hc-ring-color: initial;",
    "--b-border-width: 1px;",
    "--b-ring-width: 2px;",
]);

function generateThemeCss(file: string, themeEntries: Array<[string, ResolvedThemeSpec]>): string {
    const blocks = themeEntries.map(([key, theme]) => generateThemeRule(key, theme));
    if (file === "high-contrast.css") {
        blocks.push(CONTRAST_NORMAL_RULE);
        blocks.push(FORCED_COLORS_RULE);
    }
    return `@layer bestiary.theme {\n${blocks.join("\n\n")}\n}\n`;
}

function generateAccentsCss(accents: Record<string, AccentSpec>): string {
    const blocks: string[] = [];

    blocks.push(
        formatRuleBlock("[data-accent]", [
            "--b-ring-color: var(--b-hc-ring-color, var(--b-color-primary));",
        ])
    );

    for (const [name, spec] of Object.entries(accents)) {
        if (spec.inverted) {
            blocks.push(
                formatRuleBlock(`[data-accent="${name}"]`, [
                    "--b-is-mono: 1;",
                    `--b-color-primary: ${UNIFIED_PRIMARY_EXPR};`,
                    `--b-color-on-primary: ${UNIFIED_ON_PRIMARY_EXPR};`,
                ])
            );
        } else {
            blocks.push(
                formatRuleBlock(`[data-accent="${name}"]`, [
                    "--b-is-mono: 0;",
                    `--b-brand-h: ${spec.h};`,
                    `--b-brand-c: ${spec.c};`,
                    `--b-color-primary: ${UNIFIED_PRIMARY_EXPR};`,
                    `--b-color-on-primary: ${UNIFIED_ON_PRIMARY_EXPR};`,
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

function generateIndexDts(
    resolvedTokensData: Omit<TokensJson, "themes"> & {
        themes: Record<string, ResolvedThemeSpec>;
    },
    preamble: string
): string {
    const formatRecord = (record: Record<string, string>, indent = "        "): string => {
        const entries = Object.entries(record).map(
            ([k, v]) => `${indent}readonly ${JSON.stringify(k)}: ${JSON.stringify(v)};`
        );
        return `{\n${entries.join("\n")}\n${indent.slice(4)}}`;
    };

    const accentEntries = Object.entries(resolvedTokensData.accents).map(([k, v]) => {
        const fields = [
            `readonly h: ${v.h};`,
            `readonly c: ${v.c};`,
            ...(v.inverted ? ["readonly inverted: true;"] : []),
        ];
        return `        readonly ${JSON.stringify(k)}: { ${fields.join(" ")} };`;
    });

    const radiusEntries = Object.entries(resolvedTokensData.radiusPresets).map(
        ([k, v]) => `        readonly ${JSON.stringify(k)}: ${formatRecord(v, "            ")};`
    );

    const themeEntries = Object.entries(resolvedTokensData.themes).map(([k, t]) => {
        const lines: string[] = [
            `            readonly file: ${JSON.stringify(t.file)};`,
            `            readonly selector: ${JSON.stringify(t.selector)};`,
        ];
        if (t.extends) {
            lines.push(`            readonly extends: ${JSON.stringify(t.extends)};`);
        }
        if (t.media) {
            lines.push(`            readonly media: ${JSON.stringify(t.media)};`);
        }
        if (t.mediaRules) {
            const ruleTypes = t.mediaRules
                .map(
                    (r) =>
                        `{ readonly media: ${JSON.stringify(r.media)}; readonly selector: ${JSON.stringify(r.selector)}; }`
                )
                .join(", ");
            lines.push(`            readonly mediaRules: readonly [${ruleTypes}];`);
        }
        if (t.colorScheme) {
            lines.push(`            readonly colorScheme: ${JSON.stringify(t.colorScheme)};`);
        }
        lines.push(`            readonly tokens: ${formatRecord(t.tokens, "                ")};`);
        return `        readonly ${JSON.stringify(k)}: {\n${lines.join("\n")}\n        };`;
    });

    const layersTuple = resolvedTokensData.layers.map((l) => JSON.stringify(l)).join(", ");

    return [
        `export declare const BESTIARY_LAYERS: readonly [${layersTuple}];`,
        "export type BestiaryLayer = (typeof BESTIARY_LAYERS)[number];",
        `export declare const LAYER_PREAMBLE: ${JSON.stringify(preamble)};`,
        "",
        "export interface TokensSchema {",
        `    readonly layers: readonly [${layersTuple}];`,
        "    readonly default: {",
        `        readonly colorScheme: ${JSON.stringify(resolvedTokensData.default.colorScheme)};`,
        `        readonly parametric: ${formatRecord(resolvedTokensData.default.parametric, "            ")};`,
        `        readonly colors: ${formatRecord(resolvedTokensData.default.colors, "            ")};`,
        `        readonly surfaces: ${formatRecord(resolvedTokensData.default.surfaces, "            ")};`,
        `        readonly borders: ${formatRecord(resolvedTokensData.default.borders, "            ")};`,
        `        readonly spacing: ${formatRecord(resolvedTokensData.default.spacing, "            ")};`,
        `        readonly radii: ${formatRecord(resolvedTokensData.default.radii, "            ")};`,
        `        readonly typography: ${formatRecord(resolvedTokensData.default.typography, "            ")};`,
        `        readonly shadows: ${formatRecord(resolvedTokensData.default.shadows, "            ")};`,
        `        readonly zIndex: ${formatRecord(resolvedTokensData.default.zIndex, "            ")};`,
        `        readonly motion: ${formatRecord(resolvedTokensData.default.motion, "            ")};`,
        `        readonly breakpoints: ${formatRecord(resolvedTokensData.default.breakpoints, "            ")};`,
        "    };",
        "    readonly accents: {",
        ...accentEntries,
        "    };",
        "    readonly radiusPresets: {",
        ...radiusEntries,
        "    };",
        "    readonly themes: {",
        ...themeEntries,
        "    };",
        "}",
        "",
        "export declare const tokens: TokensSchema;",
        'export type ThemeName = "light" | "dark" | "system";',
        'export type AccentName = keyof TokensSchema["accents"];',
        'export type ContrastName = "normal" | "high";',
        'export type DensityName = "normal" | "compact";',
        'export type RadiusName = keyof TokensSchema["radiusPresets"];',
        'export type BreakpointName = keyof TokensSchema["default"]["breakpoints"];',
        'export type TokenCategory = Exclude<keyof TokensSchema["default"], "colorScheme" | "breakpoints">;',
        "export type TokenName =",
        '    | keyof TokensSchema["default"]["parametric"]',
        '    | keyof TokensSchema["default"]["colors"]',
        '    | keyof TokensSchema["default"]["surfaces"]',
        '    | keyof TokensSchema["default"]["borders"]',
        '    | keyof TokensSchema["default"]["spacing"]',
        '    | keyof TokensSchema["default"]["radii"]',
        '    | keyof TokensSchema["default"]["typography"]',
        '    | keyof TokensSchema["default"]["shadows"]',
        '    | keyof TokensSchema["default"]["zIndex"]',
        '    | keyof TokensSchema["default"]["motion"];',
        "",
    ].join("\n");
}

function buildIdeMetadata(tokensData: TokensJson): void {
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

    // 1. VS Code CSS custom data
    writeFileSync(
        join(distDir, "vscode.css-custom-data.json"),
        `${JSON.stringify({ version: 1.1, properties }, null, 2)}\n`,
        "utf8"
    );

    // 2. HTML global attributes for the 5 orthogonal theme axes
    const accentValues = Object.keys(tokensData.accents);
    const radiusValues = Object.keys(tokensData.radiusPresets);
    const htmlAttributes: Array<{
        name: string;
        description: string;
        values: string[];
    }> = [
        {
            name: "data-theme",
            description: "Bestiary UI color scheme axis.",
            values: ["light", "dark", "system"],
        },
        {
            name: "data-accent",
            description: "Bestiary UI brand accent preset axis.",
            values: accentValues,
        },
        {
            name: "data-contrast",
            description: "Bestiary UI contrast axis (WCAG AAA high-contrast or OS opt-out).",
            values: ["normal", "high"],
        },
        {
            name: "data-density",
            description: "Bestiary UI spacing & typography density axis.",
            values: ["normal", "compact"],
        },
        {
            name: "data-radius",
            description: "Bestiary UI border-radius geometry axis.",
            values: radiusValues,
        },
    ];

    // 3. VS Code HTML custom data
    const vscodeHtmlData = {
        version: 1.1,
        globalAttributes: htmlAttributes.map((attr) => ({
            name: attr.name,
            description: attr.description,
            values: attr.values.map((v) => ({ name: v })),
        })),
    };
    writeFileSync(
        join(distDir, "vscode.html-custom-data.json"),
        `${JSON.stringify(vscodeHtmlData, null, 2)}\n`,
        "utf8"
    );

    // 4. JetBrains / WebStorm web-types.json (automatic zero-plugin IDE autocomplete)
    const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")) as {
        name: string;
        version: string;
    };
    const webTypes = {
        $schema: "https://json.schemastore.org/web-types",
        name: pkg.name,
        version: pkg.version,
        "description-markup": "markdown",
        contributions: {
            html: {
                attributes: htmlAttributes.map((attr) => ({
                    name: attr.name,
                    description: attr.description,
                    value: {
                        kind: "plain",
                        type: attr.values.map((v) => `"${v}"`).join(" | "),
                    },
                    values: attr.values.map((v) => ({ name: v })),
                })),
            },
            css: {
                properties: properties.map((p) => ({
                    name: p.name,
                    description: p.description,
                })),
            },
        },
    };
    writeFileSync(
        join(distDir, "web-types.json"),
        `${JSON.stringify(webTypes, null, 2)}\n`,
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

    // 6. Resolved static tokens.json, Node 20.0+-compatible dist/index.js, self-contained dist/index.d.ts, & VS Code custom data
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
    writeFileSync(
        join(distDir, "index.d.ts"),
        generateIndexDts(resolvedTokensData, preamble),
        "utf8"
    );
    buildIdeMetadata(tokensData);

    console.log(`Built ${builtCount} CSS entry points + tokens.json + IDE metadata into dist/`);
}

main();
