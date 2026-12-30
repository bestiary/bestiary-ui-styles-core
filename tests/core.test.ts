import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transform } from "lightningcss";
import { describe, expect, it } from "vitest";
import { BESTIARY_LAYERS, LAYER_PREAMBLE, tokens } from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, "..");
const distDir = join(pkgRoot, "dist");

function collectCssFiles(dir: string): string[] {
    if (!existsSync(dir)) return [];
    const files: string[] = [];
    for (const entry of readdirSync(dir)) {
        const fullPath = join(dir, entry);
        if (statSync(fullPath).isDirectory()) {
            files.push(...collectCssFiles(fullPath));
        } else if (entry.endsWith(".css")) {
            files.push(fullPath);
        }
    }
    return files.sort();
}

/**
 * Parses an `oklch(L% C H)` string and returns its WCAG 2.1 relative luminance.
 */
function oklchToRelativeLuminance(color: string): number {
    const match = color.trim().match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/i);
    if (!match) {
        throw new Error(`Unsupported OKLCH color format: "${color}"`);
    }

    const L = match[2] === "%" ? Number(match[1]) / 100 : Number(match[1]);
    const C = Number(match[3]);
    const H = Number(match[4]);

    const rad = (H * Math.PI) / 180;
    const a = C * Math.cos(rad);
    const b = C * Math.sin(rad);

    const lPrime = L + 0.3963377774 * a + 0.2158037573 * b;
    const mPrime = L - 0.1055613458 * a - 0.0638541728 * b;
    const sPrime = L - 0.0894841775 * a - 1.291485548 * b;

    const l = lPrime * lPrime * lPrime;
    const m = mPrime * mPrime * mPrime;
    const s = sPrime * sPrime * sPrime;

    const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

    const rLin = clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    const gLin = clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    const bLin = clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);

    return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

function contrastRatio(fg: string, bg: string): number {
    const l1 = oklchToRelativeLuminance(fg);
    const l2 = oklchToRelativeLuminance(bg);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
}

const SEMANTIC_PAIRS: Array<[string, string]> = [
    ["--b-color-on-primary", "--b-color-primary"],
    ["--b-color-on-secondary", "--b-color-secondary"],
    ["--b-color-on-success", "--b-color-success"],
    ["--b-color-on-info", "--b-color-info"],
    ["--b-color-on-warning", "--b-color-warning"],
    ["--b-color-on-danger", "--b-color-danger"],
    ["--b-color-on-contrast", "--b-color-contrast"],
];

const SURFACE_TEXT_PAIRS: Array<[string, string]> = [
    ["--b-text-main", "--b-bg-canvas"],
    ["--b-text-main", "--b-bg-surface"],
    ["--b-text-main", "--b-bg-elevated"],
    ["--b-text-main", "--b-bg-sunken"],
    ["--b-text-main", "--b-bg-muted"],
    ["--b-text-muted", "--b-bg-canvas"],
    ["--b-text-muted", "--b-bg-surface"],
    ["--b-text-inverse", "--b-color-contrast"],
];

describe("@bestiary-ui/styles-core", () => {
    it("emits all expected dist/ artifacts including themes.css, accents.css, and radius.css", () => {
        const expectedFiles = [
            "index.css",
            "layers.css",
            "reset.css",
            "tokens.css",
            "base.css",
            "themes.css",
            "themes/light.css",
            "themes/dark.css",
            "themes/system.css",
            "themes/high-contrast.css",
            "themes/compact.css",
            "themes/accents.css",
            "themes/radius.css",
            "tokens.json",
            "vscode.css-custom-data.json",
            "index.js",
            "index.d.ts",
        ];

        for (const file of expectedFiles) {
            expect(existsSync(join(distDir, file)), `missing dist/${file}`).toBe(true);
        }
    });

    it("prepends the exact @layer preamble to every CSS file in dist/", () => {
        const cssFiles = collectCssFiles(distDir);
        expect(cssFiles.length).toBe(13);

        for (const file of cssFiles) {
            const content = readFileSync(file, "utf8");
            expect(
                content.startsWith(LAYER_PREAMBLE),
                `${relative(pkgRoot, file)} must start with exact @layer preamble`
            ).toBe(true);
        }
    });

    it("declares parametric OKLCH tokens on :where(:root) inside @layer bestiary.tokens", () => {
        const tokensCss = readFileSync(join(distDir, "tokens.css"), "utf8");
        expect(tokensCss).toContain("@layer bestiary.tokens");
        expect(tokensCss).toContain(":where(:root)");
        expect(tokensCss).not.toMatch(/(?<!:where\():root\{/);
        expect(tokensCss).toContain("--b-brand-h:164");
        expect(tokensCss).toContain("--b-brand-c:.15");
        expect(tokensCss).toContain("--b-neutral-h:260");
        expect(tokensCss).toContain("--b-neutral-c:1");
        expect(tokensCss).toContain("--b-primary-l:50%");
        expect(tokensCss).toContain("--b-primary-c-scale:1");
        expect(tokensCss).toContain("--b-mono-primary-l:18%");
        expect(tokensCss).toContain("--b-mono-on-primary-l:100%");
        expect(tokensCss).toContain("--b-is-mono:0");
        expect(tokensCss).toContain("--b-hc-ring-color:initial");
        expect(tokensCss).toContain("--b-ring-color:var(--b-hc-ring-color,var(--b-color-primary))");
        expect(tokensCss).toContain("var(--b-is-mono)");
        expect(tokensCss).toContain("var(--b-neutral-h)");
        expect(tokensCss).toContain("var(--b-neutral-c)");
        expect(tokensCss).not.toContain("light-dark(");
        expect(tokensCss).not.toContain("oklch(from ");

        const indexCss = readFileSync(join(distDir, "index.css"), "utf8");
        expect(indexCss).toContain("@layer bestiary.tokens");
        expect(indexCss).toContain(":where(:root)");
    });

    it("validates every built CSS file with lightningcss with zero warnings, no @apply, and no --lightningcss- artifacts", () => {
        const cssFiles = collectCssFiles(distDir);
        for (const file of cssFiles) {
            const content = readFileSync(file, "utf8");
            expect(content).not.toMatch(/@apply\b/);
            expect(content).not.toContain("--lightningcss-");

            const res = transform({
                filename: relative(pkgRoot, file),
                code: Buffer.from(content),
                minify: false,
                errorRecovery: false,
            });
            expect(res.warnings, `warnings in ${relative(pkgRoot, file)}`).toEqual([]);
        }
    });

    it("keeps dist/tokens.json and vscode.css-custom-data.json 100% static without var() fallbacks", () => {
        const distTokensRaw = readFileSync(join(distDir, "tokens.json"), "utf8");
        expect(distTokensRaw).not.toContain("var(");

        const distTokens = JSON.parse(distTokensRaw);
        expect(distTokens.default.colors["--b-color-primary"]).toBe("oklch(50% 0.15 164)");
        expect(distTokens.default.colors["--b-color-success"]).toBe("oklch(49% 0.15 146)");
        expect(distTokens.default.surfaces["--b-bg-elevated"]).toBe("oklch(100% 0 0)");
        expect(distTokens.default.borders["--b-border-strong"]).toBe("oklch(63% 0.015 260)");
        expect(distTokens.themes.system.tokens["--b-bg-canvas"]).toBe(
            distTokens.themes.dark.tokens["--b-bg-canvas"]
        );

        const vscodeRaw = readFileSync(join(distDir, "vscode.css-custom-data.json"), "utf8");
        expect(vscodeRaw).not.toContain("var(");
    });

    it("verifies WCAG 2.1 AA (>=4.5:1) for light/dark and WCAG 1.4.11 (>=3.0:1) for border-strong", () => {
        const distTokens = JSON.parse(readFileSync(join(distDir, "tokens.json"), "utf8"));
        const defaultMap: Record<string, string> = {
            ...distTokens.default.colors,
            ...distTokens.default.surfaces,
            ...distTokens.default.borders,
        };
        const darkMap: Record<string, string> = {
            ...defaultMap,
            ...distTokens.themes.dark.tokens,
        };

        for (const [fg, bg] of [...SEMANTIC_PAIRS, ...SURFACE_TEXT_PAIRS]) {
            const lightRatio = contrastRatio(defaultMap[fg], defaultMap[bg]);
            expect(
                lightRatio,
                `Default light contrast ${fg} on ${bg} = ${lightRatio.toFixed(2)}:1 (< 4.5:1)`
            ).toBeGreaterThanOrEqual(4.5);

            const darkRatio = contrastRatio(darkMap[fg], darkMap[bg]);
            expect(
                darkRatio,
                `Dark contrast ${fg} on ${bg} = ${darkRatio.toFixed(2)}:1 (< 4.5:1)`
            ).toBeGreaterThanOrEqual(4.5);
        }

        const lightBorderRatio = contrastRatio(
            defaultMap["--b-border-strong"],
            defaultMap["--b-bg-surface"]
        );
        expect(
            lightBorderRatio,
            `Light --b-border-strong on surface = ${lightBorderRatio.toFixed(2)}:1 (< 3.0:1)`
        ).toBeGreaterThanOrEqual(3.0);
    });

    it("verifies WCAG 2.1 AAA (>=7.0:1) for light and dark high-contrast pairs", () => {
        const distTokens = JSON.parse(readFileSync(join(distDir, "tokens.json"), "utf8"));
        const hcMap: Record<string, string> = {
            ...distTokens.default.colors,
            ...distTokens.default.surfaces,
            ...distTokens.themes.highContrast.tokens,
        };

        for (const [fg, bg] of [...SEMANTIC_PAIRS, ...SURFACE_TEXT_PAIRS]) {
            const ratio = contrastRatio(hcMap[fg], hcMap[bg]);
            expect(
                ratio,
                `High-contrast light ${fg} on ${bg} = ${ratio.toFixed(2)}:1 (< 7.0:1)`
            ).toBeGreaterThanOrEqual(7.0);
        }

        for (const bg of ["--b-bg-sunken", "--b-bg-muted"]) {
            const ratio = contrastRatio(hcMap["--b-color-primary"], hcMap[bg]);
            expect(
                ratio,
                `High-contrast light emerald primary on ${bg} = ${ratio.toFixed(2)}:1 (< 7.0:1)`
            ).toBeGreaterThanOrEqual(7.0);
        }

        const hcDarkMap: Record<string, string> = {
            ...distTokens.default.colors,
            ...distTokens.default.surfaces,
            ...distTokens.themes.dark.tokens,
            ...distTokens.themes.highContrastDark.tokens,
        };

        for (const [fg, bg] of [...SEMANTIC_PAIRS, ...SURFACE_TEXT_PAIRS]) {
            const ratio = contrastRatio(hcDarkMap[fg], hcDarkMap[bg]);
            expect(
                ratio,
                `High-contrast dark ${fg} on ${bg} = ${ratio.toFixed(2)}:1 (< 7.0:1)`
            ).toBeGreaterThanOrEqual(7.0);
        }
    });

    it("verifies WCAG 2.1 AA/AAA across the full 6 accents x 4 modes (24 combinations) matrix", () => {
        const distTokens = JSON.parse(readFileSync(join(distDir, "tokens.json"), "utf8"));
        const accents = distTokens.accents as Record<
            string,
            { h: number; c: number; inverted?: boolean }
        >;

        expect(Object.keys(accents)).toEqual([
            "emerald",
            "blue",
            "indigo",
            "mono",
            "amber",
            "rose",
        ]);

        const modes = [
            {
                name: "light",
                minRatio: 4.5,
                primaryL: 50,
                cScale: 1,
                onL: 99,
                onC: 0.005,
                monoBg: "oklch(18% 0 0)",
                monoFg: "oklch(100% 0 0)",
            },
            {
                name: "dark",
                minRatio: 4.5,
                primaryL: 68,
                cScale: 1.05,
                onL: 16,
                onC: 0.02,
                monoBg: "oklch(96% 0 0)",
                monoFg: "oklch(12% 0 0)",
            },
            {
                name: "hc-light",
                minRatio: 7.0,
                primaryL: 37,
                cScale: 1.05,
                onL: 100,
                onC: 0,
                monoBg: "oklch(0% 0 0)",
                monoFg: "oklch(100% 0 0)",
            },
            {
                name: "hc-dark",
                minRatio: 7.0,
                primaryL: 80,
                cScale: 1.05,
                onL: 0,
                onC: 0,
                monoBg: "oklch(100% 0 0)",
                monoFg: "oklch(0% 0 0)",
            },
        ] as const;

        let checked = 0;
        for (const [accentName, spec] of Object.entries(accents)) {
            for (const mode of modes) {
                const primary = spec.inverted
                    ? mode.monoBg
                    : `oklch(${mode.primaryL}% ${(spec.c * mode.cScale).toFixed(4)} ${spec.h})`;
                const onPrimary = spec.inverted
                    ? mode.monoFg
                    : `oklch(${mode.onL}% ${mode.onC} ${spec.h})`;

                const ratio = contrastRatio(onPrimary, primary);
                expect(
                    ratio,
                    `Matrix [${accentName} x ${mode.name}] ${onPrimary} on ${primary} = ${ratio.toFixed(2)}:1 (< ${mode.minRatio}:1)`
                ).toBeGreaterThanOrEqual(mode.minRatio);
                checked++;
            }
        }
        expect(checked).toBe(24);
    });

    it("prevents IACVT border bug and list bullet overflow in reset.css and includes @media print in base.css", () => {
        const resetCss = readFileSync(join(distDir, "reset.css"), "utf8");
        expect(resetCss).toContain("var(--b-border-default,oklch(84% .01 260))");
        expect(resetCss).toContain("list-style:none");

        const baseCss = readFileSync(join(distDir, "base.css"), "utf8");
        const indexCss = readFileSync(join(distDir, "index.css"), "utf8");
        expect(baseCss).not.toContain("&:hover");
        expect(indexCss).not.toContain("&:hover");
        expect(baseCss).toContain("a:hover");
        expect(baseCss).toContain("font-family:var(--b-font-display)");
        expect(baseCss).toContain("font-weight:var(--b-font-weight-semibold)");
        expect(baseCss).toContain("letter-spacing:var(--b-tracking-tight)");
        expect(baseCss).toContain("@media print");
        expect(baseCss).toContain(":root,[data-theme],[data-contrast],[data-accent]");
        expect(baseCss).toContain("--b-primary-l:42%");
        expect(baseCss).toContain("--b-mono-primary-l:0%");
        expect(baseCss).toContain("--b-bg-sunken:");
        expect(baseCss).toContain("--b-border-default:");
        expect(baseCss).toContain("box-shadow:none!important");
        expect(baseCss).toContain("--b-duration-slow:.01ms");
        expect(baseCss).toContain("--b-shadow-xl:none");

        const printBlockStart = baseCss.indexOf("@media print");
        expect(printBlockStart).toBeGreaterThan(-1);
        const printBlock = baseCss.slice(printBlockStart);
        for (const semantic of ["secondary", "success", "info", "warning", "danger", "contrast"]) {
            const colorMatch = printBlock.match(
                new RegExp(`--b-color-${semantic}:(oklch\\([^)]+\\))`)
            );
            const onColorMatch = printBlock.match(
                new RegExp(`--b-color-on-${semantic}:(oklch\\([^)]+\\))`)
            );
            expect(colorMatch, `missing @media print --b-color-${semantic}`).not.toBeNull();
            expect(onColorMatch, `missing @media print --b-color-on-${semantic}`).not.toBeNull();

            const colorVal = colorMatch?.[1] ?? "";
            const onColorVal = onColorMatch?.[1] ?? "";
            expect(
                contrastRatio(colorVal, "oklch(100% 0 0)"),
                `print --b-color-${semantic} on #fff must be >= 4.5:1`
            ).toBeGreaterThanOrEqual(4.5);
            expect(
                contrastRatio(onColorVal, colorVal),
                `print --b-color-on-${semantic} on --b-color-${semantic} must be >= 4.5:1`
            ).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("supports all 5 orthogonal theme axes, aggregated dist/themes.css, accents.css, and radius.css", () => {
        const lightCss = readFileSync(join(distDir, "themes/light.css"), "utf8");
        expect(lightCss).toContain("@layer bestiary.theme");
        expect(lightCss).toContain("[data-theme=light]");
        expect(lightCss).toContain("color-scheme:light");
        expect(lightCss).toContain("--b-hc-ring-color:initial");
        expect(lightCss).toContain("--b-border-width:1px");
        expect(lightCss).toContain("--b-ring-width:2px");

        const darkCss = readFileSync(join(distDir, "themes/dark.css"), "utf8");
        expect(darkCss).toContain("[data-theme=dark]");
        expect(darkCss).toContain("--b-hc-ring-color:initial");
        expect(darkCss).toContain("--b-primary-l:68%");
        expect(darkCss).toContain("--b-primary-c-scale:1.05");
        expect(darkCss).toContain("--b-mono-primary-l:96%");
        expect(darkCss).toContain("--b-mono-on-primary-l:12%");

        const systemCss = readFileSync(join(distDir, "themes/system.css"), "utf8");
        expect(systemCss).toContain("prefers-color-scheme:dark");
        expect(systemCss).toContain(":where(:root:not([data-theme])),[data-theme=system]");
        expect(systemCss).toContain("--b-primary-l:68%");
        expect(systemCss).toContain("--b-primary-c-scale:1.05");
        expect(systemCss).toContain("--b-mono-primary-l:96%");

        const hcCss = readFileSync(join(distDir, "themes/high-contrast.css"), "utf8");
        expect(hcCss).toContain("[data-contrast=high]");
        expect(hcCss).not.toContain("data-theme=high-contrast");
        expect(hcCss).toContain("[data-theme=light][data-contrast=high]");
        expect(hcCss).toContain("[data-theme=dark][data-contrast=high]");
        expect(hcCss).toContain("[data-theme=light]:not([data-contrast=normal])");
        expect(hcCss).toContain("[data-theme=system]:not([data-contrast=normal])");
        expect(hcCss).toContain("--b-hc-ring-color:oklch(0% 0 0)");
        expect(hcCss).toContain("--b-hc-ring-color:oklch(100% 0 0)");
        expect(hcCss).toContain(
            "[data-contrast=normal]{--b-hc-ring-color:initial;--b-border-width:1px;--b-ring-width:2px}"
        );
        expect(hcCss).toContain("prefers-contrast:more");
        expect(hcCss).toContain("forced-colors:active");
        expect(hcCss).not.toMatch(/@media \(forced-colors:active\)\{:where\(:root\)/);
        expect(hcCss).toContain("--b-color-primary:Highlight!important");
        expect(hcCss).toContain("--b-mono-primary-l:0%");
        expect(hcCss).toContain("--b-mono-primary-l:100%");
        expect(hcCss).toContain("[data-theme=system][data-contrast=high]");

        const compactCss = readFileSync(join(distDir, "themes/compact.css"), "utf8");
        expect(compactCss).toContain("[data-density=compact]");
        expect(compactCss).toContain("[data-density=normal]");
        expect(compactCss).not.toContain("--b-radius-");

        const accentsCss = readFileSync(join(distDir, "themes/accents.css"), "utf8");
        for (const accent of ["emerald", "blue", "indigo", "mono", "amber", "rose"]) {
            expect(accentsCss).toContain(`[data-accent=${accent}]`);
        }
        expect(accentsCss).not.toContain(":not(#_)");
        expect(accentsCss).not.toContain("--b-neutral-h:260");
        expect(accentsCss).not.toContain("--b-neutral-c:");
        expect(accentsCss).not.toContain(":is([data-theme]");
        expect(accentsCss).toContain("[data-accent=mono]{--b-is-mono:1");
        expect(accentsCss).toContain("--b-is-mono:0");
        expect(accentsCss).toContain(
            "[data-accent]{--b-ring-color:var(--b-hc-ring-color,var(--b-color-primary))}"
        );

        const radiusCss = readFileSync(join(distDir, "themes/radius.css"), "utf8");
        for (const radius of ["sharp", "default", "round"]) {
            expect(radiusCss).toContain(`[data-radius=${radius}]`);
        }

        const themesBundle = readFileSync(join(distDir, "themes.css"), "utf8");
        expect(themesBundle).toContain("[data-theme=light]");
        expect(themesBundle).toContain("[data-theme=dark]");
        expect(themesBundle).toContain("prefers-color-scheme:dark");
        expect(themesBundle).toContain("[data-contrast=high]");
        expect(themesBundle).toContain("[data-density=compact]");
    });

    it("exports BESTIARY_LAYERS, LAYER_PREAMBLE, tokens, and package.json subpaths (Node 20.0+ compatible)", async () => {
        expect(BESTIARY_LAYERS).toEqual([
            "bestiary.reset",
            "bestiary.tokens",
            "bestiary.theme",
            "bestiary.base",
            "bestiary.components",
            "bestiary.utilities",
        ]);
        expect(LAYER_PREAMBLE).toBe(
            "@layer bestiary.reset, bestiary.tokens, bestiary.theme, bestiary.base, bestiary.components, bestiary.utilities;"
        );
        expect(tokens.default.colors["--b-color-primary"]).toBe("oklch(50% 0.15 164)");

        const distIndexJs = readFileSync(join(distDir, "index.js"), "utf8");
        expect(distIndexJs).not.toContain("with {");
        expect(distIndexJs).not.toContain("assert {");

        const distMod = await import(pathToFileURL(join(distDir, "index.js")).href);
        expect(distMod.BESTIARY_LAYERS).toEqual(BESTIARY_LAYERS);
        expect(distMod.LAYER_PREAMBLE).toBe(LAYER_PREAMBLE);
        expect(distMod.tokens).toEqual(tokens);
        expect(distMod.tokens.themes.system.tokens["--b-bg-canvas"]).toBe(
            distMod.tokens.themes.dark.tokens["--b-bg-canvas"]
        );

        const pkgJson = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8"));
        expect(pkgJson.exports["./package.json"]).toBe("./package.json");
        expect(pkgJson.exports["./themes.css"]).toBe("./dist/themes.css");
        expect(pkgJson.exports["./themes/*.css"]).toBe("./dist/themes/*.css");
        expect(pkgJson.scripts.prepublishOnly).toBe("pnpm build && pnpm typecheck && pnpm test");
        expect(pkgJson.scripts.lint).toBe("biome lint src scripts tests");
    });

    it("emits self-contained dist/index.d.ts without tokens.json import or broken .d.ts.map and compiles cleanly under NodeNext without skipLibCheck", () => {
        const dtsPath = join(distDir, "index.d.ts");
        const dts = readFileSync(dtsPath, "utf8");
        expect(dts).not.toContain("./tokens.json");
        expect(existsSync(join(distDir, "index.d.ts.map"))).toBe(false);

        const tmpDir = mkdtempSync(join(tmpdir(), "bestiary-nodenext-"));
        try {
            const consumerPath = join(tmpDir, "consumer.ts");
            const importPath = join(distDir, "index.js");
            writeFileSync(
                consumerPath,
                [
                    `import { BESTIARY_LAYERS, LAYER_PREAMBLE, tokens, type ThemeName, type TokenName } from ${JSON.stringify(importPath)};`,
                    'export const theme: ThemeName = "dark";',
                    'export const token: TokenName = "--b-primary-c-scale";',
                    'export const systemCanvas: string = tokens.themes.system.tokens["--b-bg-canvas"];',
                    'export const systemScheme: "dark" = tokens.themes.system.colorScheme;',
                    "export const layersCount: number = BESTIARY_LAYERS.length + LAYER_PREAMBLE.length;",
                    "",
                ].join("\n"),
                "utf8"
            );

            const tscBin = join(pkgRoot, "node_modules", ".bin", "tsc");
            execFileSync(
                tscBin,
                [
                    consumerPath,
                    "--noEmit",
                    "--strict",
                    "--target",
                    "ES2022",
                    "--module",
                    "NodeNext",
                    "--moduleResolution",
                    "NodeNext",
                ],
                { encoding: "utf8" }
            );
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it("emits valid web-types.json and vscode.html-custom-data.json for all 5 theme axes and 87 CSS tokens", () => {
        const webTypes = JSON.parse(readFileSync(join(distDir, "web-types.json"), "utf8")) as {
            name: string;
            contributions: {
                html: { attributes: Array<{ name: string; values: Array<{ name: string }> }> };
                css: { properties: Array<{ name: string; description: string }> };
            };
        };
        expect(webTypes.name).toBe("@bestiary-ui/styles-core");
        const attrNames = webTypes.contributions.html.attributes.map((a) => a.name);
        expect(attrNames).toEqual([
            "data-theme",
            "data-accent",
            "data-contrast",
            "data-density",
            "data-radius",
        ]);
        const accentAttr = webTypes.contributions.html.attributes.find(
            (a) => a.name === "data-accent"
        );
        expect(accentAttr?.values.map((v) => v.name)).toEqual([
            "emerald",
            "blue",
            "indigo",
            "mono",
            "amber",
            "rose",
        ]);
        expect(webTypes.contributions.css.properties.length).toBe(87);

        const vscodeHtml = JSON.parse(
            readFileSync(join(distDir, "vscode.html-custom-data.json"), "utf8")
        ) as {
            version: number;
            globalAttributes: Array<{ name: string; values: Array<{ name: string }> }>;
        };
        expect(vscodeHtml.version).toBe(1.1);
        expect(vscodeHtml.globalAttributes.map((a) => a.name)).toEqual(attrNames);
    });
});
