export type ThemeMode = "night" | "paper";
export type ThemeTone = "single" | "double";

export const PALETTE_IDS = [
  "vanta",
  "titanium",
  "ember",
  "crimson",
  "azure",
  "monaco",
  "solar",
  "neon",
  "grandprix",
] as const;

export type PaletteId = (typeof PALETTE_IDS)[number];

export type PaletteColors = {
  primary: string;
  deep: string;
  secondary: string;
  /** The theme's own tinted neutrals — a palette repaints the whole
   *  cabin (backdrop, cards, ink), not just the accent trim. */
  bg: string;
  surface: string;
  ink: string;
};

export type Palette = {
  id: PaletteId;
  name: string;
  tone: ThemeTone;
  note: string;
  night: PaletteColors;
  paper: PaletteColors;
};

export const DEFAULT_PALETTE: PaletteId = "vanta";

/** Fleet Ledger (everything outside /store) opens in Neon 2 TONE — see
 *  src/app/layout.tsx themeScript and useTheme's per-route fallback. */
export const FLEET_DEFAULT_PALETTE: PaletteId = "neon";

/** Fallback neutrals before any palette applies (the Vanta defaults).
 *  Every palette then overrides them with its own tinted ramp — see the
 *  bg/surface/ink fields on each palette. Keep in sync with globals.css. */
export const PALETTE_BASE: Record<ThemeMode, { bg: string; surface: string; ink: string }> = {
  night: { bg: "#070707", surface: "#09090a", ink: "#f4efe4" },
  paper: { bg: "#f1f3f5", surface: "#fafbfd", ink: "#0e1217" },
};

/**
 * Accent pairs. CSS owns the live OKLCH values; these are the picker's
 * preview swatches and hex labels (the sRGB equivalents of the CSS values).
 * Keep both copies in sync.
 */
export const PALETTES: Palette[] = [
  {
    id: "vanta",
    name: "Vanta",
    tone: "single",
    note: "House gold on black steel.",
    night: { primary: "#d4af4f", deep: "#a8863a", secondary: "#e6c976", bg: "#0b0804", surface: "#0f0c07", ink: "#f2eee6" },
    paper: { primary: "#8a6d1f", deep: "#6b5418", secondary: "#a8863a", bg: "#f6f1e5", surface: "#fefbf3", ink: "#1c160d" },
  },
  {
    id: "titanium",
    name: "Titanium",
    tone: "single",
    note: "Factory silver on graphite.",
    night: { primary: "#dbe2ea", deep: "#aab6c4", secondary: "#9aa7b8", bg: "#06090c", surface: "#0b0e11", ink: "#e9eff7" },
    paper: { primary: "#3e4b52", deep: "#283438", secondary: "#576972", bg: "#edf2f6", surface: "#f8fbff", ink: "#101820" },
  },
  {
    id: "ember",
    name: "Ember",
    tone: "single",
    note: "Burnt orange, warm cabin.",
    night: { primary: "#ffb35c", deep: "#d9822a", secondary: "#ffd8a8", bg: "#0e0704", surface: "#130b08", ink: "#f5ede7" },
    paper: { primary: "#9d4c40", deep: "#7e413b", secondary: "#a7391e", bg: "#fceee5", surface: "#fff9f2", ink: "#1f1411" },
  },
  {
    id: "crimson",
    name: "Crimson",
    tone: "single",
    note: "Race red, high alert.",
    night: { primary: "#ff5d6c", deep: "#c92f3f", secondary: "#ffb3b8", bg: "#0e0506", surface: "#13090a", ink: "#f7ebeb" },
    paper: { primary: "#b90098", deep: "#8e0077", secondary: "#b2099d", bg: "#fceded", surface: "#fff8f8", ink: "#1f1314" },
  },
  {
    id: "azure",
    name: "Azure",
    tone: "single",
    note: "Ice blue, night highway.",
    night: { primary: "#6cc7ff", deep: "#2f8fd6", secondary: "#a8e0ff", bg: "#030911", surface: "#060e16", ink: "#e8f0f6" },
    paper: { primary: "#00748d", deep: "#005a6f", secondary: "#3a78a1", bg: "#e9f3fa", surface: "#f6fcff", ink: "#0f1820" },
  },
  {
    id: "monaco",
    name: "Monaco",
    tone: "double",
    note: "Red and cream, old-school paddock.",
    night: { primary: "#f84a54", deep: "#be2038", secondary: "#f4e3bf", bg: "#0e0706", surface: "#130b09", ink: "#f3eee6" },
    paper: { primary: "#c900a1", deep: "#930078", secondary: "#8b5a30", bg: "#fdeee8", surface: "#fff9f5", ink: "#201412" },
  },
  {
    id: "solar",
    name: "Solar",
    tone: "double",
    note: "Orange and cyan, sunset run.",
    night: { primary: "#fac547", deep: "#c8942d", secondary: "#4cdbe3", bg: "#0e0803", surface: "#100d07", ink: "#f2eee6" },
    paper: { primary: "#a5434e", deep: "#8a4119", secondary: "#007c37", bg: "#faefe5", surface: "#fffaf2", ink: "#1e150e" },
  },
  {
    id: "neon",
    name: "Neon",
    tone: "double",
    note: "Magenta and cyan, underground.",
    night: { primary: "#f13ed6", deep: "#bb1ba5", secondary: "#45e8e8", bg: "#0b040d", surface: "#100812", ink: "#f2ecf4" },
    paper: { primary: "#be00e3", deep: "#9000ac", secondary: "#007d24", bg: "#f8edf9", surface: "#fff8ff", ink: "#1b141d" },
  },
  {
    id: "grandprix",
    name: "Grand Prix",
    tone: "double",
    note: "Gold and oxblood, trophy room.",
    night: { primary: "#e0af3b", deep: "#ac7d1b", secondary: "#ce3e5d", bg: "#0c0703", surface: "#110b06", ink: "#f3eee6" },
    paper: { primary: "#845d2b", deep: "#6c4924", secondary: "#a00035", bg: "#fdebde", surface: "#fff9f3", ink: "#1f150f" },
  },
];

export function isPaletteId(value: string | null): value is PaletteId {
  return value !== null && (PALETTE_IDS as readonly string[]).includes(value);
}
