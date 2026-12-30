import tokensJson from "./tokens.json";

export const BESTIARY_LAYERS = [
    "bestiary.reset",
    "bestiary.tokens",
    "bestiary.theme",
    "bestiary.base",
    "bestiary.components",
    "bestiary.utilities",
] as const;

export type BestiaryLayer = (typeof BESTIARY_LAYERS)[number];

export const LAYER_PREAMBLE = `@layer ${BESTIARY_LAYERS.join(", ")};` as const;

const resolvedTokens = {
    ...tokensJson,
    themes: {
        ...tokensJson.themes,
        system: {
            ...tokensJson.themes.system,
            colorScheme: tokensJson.themes.dark.colorScheme,
            tokens: { ...tokensJson.themes.dark.tokens },
        },
    },
};

export const tokens = resolvedTokens;

export type TokensSchema = typeof resolvedTokens;

export type ThemeName = "light" | "dark" | "system";

export type AccentName = keyof TokensSchema["accents"];

export type ContrastName = "normal" | "high";

export type DensityName = "normal" | "compact";

export type RadiusName = keyof TokensSchema["radiusPresets"];

export type BreakpointName = keyof TokensSchema["default"]["breakpoints"];

export type TokenCategory = Exclude<keyof TokensSchema["default"], "colorScheme" | "breakpoints">;

export type TokenName =
    | keyof TokensSchema["default"]["parametric"]
    | keyof TokensSchema["default"]["colors"]
    | keyof TokensSchema["default"]["surfaces"]
    | keyof TokensSchema["default"]["borders"]
    | keyof TokensSchema["default"]["spacing"]
    | keyof TokensSchema["default"]["radii"]
    | keyof TokensSchema["default"]["typography"]
    | keyof TokensSchema["default"]["shadows"]
    | keyof TokensSchema["default"]["zIndex"]
    | keyof TokensSchema["default"]["motion"];
