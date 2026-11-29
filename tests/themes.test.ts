import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  DEFAULT_PALETTE,
  FLEET_DEFAULT_PALETTE,
  PALETTES,
  PALETTE_BASE,
  PALETTE_IDS,
} from "../src/lib/themes.ts";

const css = fs.readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const HEX = /^#[0-9a-f]{6}$/i;

/** oklch(L C H) -> sRGB #rrggbb (Björn Ottosson's OKLab matrices). */
function oklchToHex(L: number, C: number, H: number): string {
  const hr = (H * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
  const channels = lin.map((c) => {
    const v = Math.min(1, Math.max(0, c));
    const srgb = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(srgb * 255);
  });
  return "#" + channels.map((v) => v.toString(16).padStart(2, "0")).join("");
}

const OKLCH = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/;
const TOKEN = /--color-([a-z-]+):\s*(oklch\([^)]+\))/gi;

/** Pull `--color-<name>` oklch values out of a css block body. */
function tokens(body: string): Map<string, string> {
  const map = new Map<string, string>();
  let m;
  while ((m = TOKEN.exec(body)) !== null) {
    map.set(m[1].toLowerCase(), m[2]);
  }
  return map;
}

/** Body of `[data-palette="<id>"] { ... }` (the night accent overrides). */
function nightBlock(id: string): string {
  return new RegExp(`\\[data-palette="${id}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
}

/** Body of `[data-theme="paper"][data-palette="<id>"] { ... }`. */
function dayBlock(id: string): string {
  return new RegExp(`\\[data-theme="paper"\\]\\[data-palette="${id}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
}

/** Body of the `@theme { ... }` primitives block (night neutrals). */
const themeBody = /@theme\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

/** Body of the standalone daylight token block `[data-theme="paper"] { ... }`. */
const dayTokensBody = /\n\[data-theme="paper"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

/** Picker hex vs css oklch, within +/-1 per channel (formatting round-off). */
function hexClose(cssColor: string, pickerHex: string): boolean {
  const m = cssColor.match(OKLCH);
  assert.ok(m, `not an oklch colour: ${cssColor}`);
  const cssHex = oklchToHex(Number(m[1]), Number(m[2]), Number(m[3]));
  return (
    Math.abs(parseInt(cssHex.slice(1, 3), 16) - parseInt(pickerHex.slice(1, 3), 16)) <= 1 &&
    Math.abs(parseInt(cssHex.slice(3, 5), 16) - parseInt(pickerHex.slice(3, 5), 16)) <= 1 &&
    Math.abs(parseInt(cssHex.slice(5, 7), 16) - parseInt(pickerHex.slice(5, 7), 16)) <= 1
  );
}

describe("theme palettes", () => {
  it("ships nine unique palettes with the default in the list", () => {
    assert.equal(PALETTES.length, 9);
    assert.deepEqual(
      PALETTES.map((palette) => palette.id),
      [...PALETTE_IDS],
    );
    assert.ok(PALETTE_IDS.includes(DEFAULT_PALETTE));
  });

  it("keeps both single-tone and double-tone groups populated", () => {
    const single = PALETTES.filter((palette) => palette.tone === "single");
    const double = PALETTES.filter((palette) => palette.tone === "double");
    assert.ok(single.length >= 3);
    assert.ok(double.length >= 3);
  });

  it("uses six-digit hex colours for every mode", () => {
    for (const palette of PALETTES) {
      for (const mode of ["night", "paper"] as const) {
        const colors = palette[mode];
        for (const color of [colors.primary, colors.deep, colors.secondary]) {
          assert.match(color, HEX, `${palette.id} ${mode} has an invalid colour`);
        }
      }
    }
    for (const mode of ["night", "paper"] as const) {
      for (const color of Object.values(PALETTE_BASE[mode])) {
        assert.match(color, HEX);
      }
    }
  });

  it("keeps globals.css (oklch) in sync with the picker's hex labels", () => {
    // picker role -> css token
    type AccentRole = "primary" | "deep" | "secondary";
    const role: Record<AccentRole, string> = {
      primary: "racing",
      deep: "racing-deep",
      secondary: "blueprint",
    };
    for (const palette of PALETTES) {
      assert.ok(
        css.includes(`[data-palette="${palette.id}"]`),
        `missing night block for ${palette.id}`,
      );
      assert.ok(
        css.includes(`[data-theme="paper"][data-palette="${palette.id}"]`),
        `missing daylight block for ${palette.id}`,
      );
      const nightBody = nightBlock(palette.id);
      const dayBody = dayBlock(palette.id);
      assert.ok(nightBody, `night block not parsed for ${palette.id}`);
      assert.ok(dayBody, `daylight block not parsed for ${palette.id}`);
      const nightTokens = tokens(nightBody);
      const dayTokens = tokens(dayBody);
      for (const roleName of Object.keys(role) as AccentRole[]) {
        const tokenName = role[roleName];
        const cssValue = nightTokens.get(tokenName);
        assert.ok(cssValue, `globals.css night ${palette.id} missing --color-${tokenName}`);
        assert.ok(
          hexClose(cssValue, palette.night[roleName]),
          `globals.css ${palette.id} night --color-${tokenName} (${cssValue}) drifted from picker ${palette.night[roleName]}`,
        );
        const dayValue = dayTokens.get(tokenName);
        assert.ok(dayValue, `globals.css daylight ${palette.id} missing --color-${tokenName}`);
        assert.ok(
          hexClose(dayValue, palette.paper[roleName]),
          `globals.css ${palette.id} daylight --color-${tokenName} (${dayValue}) drifted from picker ${palette.paper[roleName]}`,
        );
      }
      // The cabin neutrals are part of the theme, not shared trim: each
      // palette block must carry the same tinted ramp the picker previews.
      const neutralRole = { bg: "paper", surface: "paper-raised", ink: "ink" } as const;
      for (const field of Object.keys(neutralRole) as (keyof typeof neutralRole)[]) {
        const tokenName = neutralRole[field];
        const nightValue = nightTokens.get(tokenName);
        assert.ok(nightValue, `globals.css night ${palette.id} missing --color-${tokenName}`);
        assert.ok(
          hexClose(nightValue, palette.night[field]),
          `globals.css ${palette.id} night --color-${tokenName} (${nightValue}) drifted from picker ${palette.night[field]}`,
        );
        const dayValue = dayTokens.get(tokenName);
        assert.ok(dayValue, `globals.css daylight ${palette.id} missing --color-${tokenName}`);
        assert.ok(
          hexClose(dayValue, palette.paper[field]),
          `globals.css ${palette.id} daylight --color-${tokenName} (${dayValue}) drifted from picker ${palette.paper[field]}`,
        );
      }
    }
  });

  it("keeps the neutral surfaces in sync with PALETTE_BASE", () => {
    assert.ok(themeBody, "@theme block not found");
    assert.ok(dayTokensBody, 'daylight [data-theme="paper"] block not found');
    const nightTokens = tokens(themeBody);
    const dayTokens = tokens(dayTokensBody);
    type SurfaceRole = "bg" | "surface" | "ink";
    const surfaceRole: Record<SurfaceRole, string> = {
      bg: "paper",
      surface: "paper-raised",
      ink: "ink",
    };
    for (const roleName of Object.keys(surfaceRole) as SurfaceRole[]) {
      const tokenName = surfaceRole[roleName];
      const nightValue = nightTokens.get(tokenName);
      assert.ok(nightValue, `@theme missing --color-${tokenName}`);
      assert.ok(
        hexClose(nightValue, PALETTE_BASE.night[roleName]),
        `night --color-${tokenName} (${nightValue}) drifted from PALETTE_BASE ${PALETTE_BASE.night[roleName]}`,
      );
      const dayValue = dayTokens.get(tokenName);
      assert.ok(dayValue, `daylight block missing --color-${tokenName}`);
      assert.ok(
        hexClose(dayValue, PALETTE_BASE.paper[roleName]),
        `daylight --color-${tokenName} (${dayValue}) drifted from PALETTE_BASE ${PALETTE_BASE.paper[roleName]}`,
      );
    }
  });

  it("wires the counterpoint to real utilities (tone 2 can actually paint)", () => {
    // Tailwind generates bg/text/border/stroke utilities only for --color-*
    // tokens registered in @theme. --color-blueprint living ONLY in the
    // [data-palette] blocks left every tone-2 class a silent no-op, so
    // double-tone palettes rendered as single-tone everywhere.
    const themeTokens = tokens(themeBody);
    const fallback = themeTokens.get("blueprint");
    assert.ok(fallback, "@theme must register --color-blueprint");
    const house = PALETTES.find((p) => p.id === DEFAULT_PALETTE)!;
    assert.ok(
      hexClose(fallback, house.night.secondary),
      `@theme --color-blueprint (${fallback}) should default to the house counterpoint ${house.night.secondary}`,
    );
  });

  it("makes double-tone palettes visibly two-hued and single-tone ones one-hued", () => {
    // A palette can be wired correctly and still LOOK single-tone if its
    // two accents sit a few degrees apart on the hue wheel (Neon night was
    // blue 260 vs blue 250; Monaco night set every accent to the same
    // near-black). Lock the visible difference, not just the plumbing:
    // doubles must split hues by >= 40 degrees in BOTH modes, singles must
    // keep their counterpoint inside the primary's hue family (<= 30).
    const hueOf = (oklch: string) => Number(oklch.match(OKLCH)![3]);
    const lightOf = (oklch: string) => Number(oklch.match(OKLCH)![1]);
    const hueDistance = (a: number, b: number) => {
      const d = Math.abs(a - b) % 360;
      return d > 180 ? 360 - d : d;
    };
    for (const palette of PALETTES) {
      for (const [mode, body] of [
        ["night", nightBlock(palette.id)],
        ["daylight", dayBlock(palette.id)],
      ] as const) {
        const block = tokens(body);
        const racing = block.get("racing")!;
        const blueprint = block.get("blueprint")!;
        const distance = hueDistance(hueOf(racing), hueOf(blueprint));
        if (palette.tone === "double") {
          assert.ok(
            distance >= 40,
            `${palette.id} ${mode} is labelled double-tone but its accents are only ${distance}deg apart (racing ${racing} vs blueprint ${blueprint})`,
          );
        } else {
          assert.ok(
            distance <= 30,
            `${palette.id} ${mode} is labelled single-tone but its counterpoint sits ${distance}deg from the primary (racing ${racing} vs blueprint ${blueprint})`,
          );
        }
      }
      // Night accents must be light enough to see on the near-black night
      // background (Monaco night shipped at lightness 0.2 — invisible).
      const night = tokens(nightBlock(palette.id));
      for (const tokenName of ["racing", "blueprint"]) {
        const value = night.get(tokenName)!;
        assert.ok(
          lightOf(value) >= 0.45,
          `${palette.id} night --color-${tokenName} (${value}) is too dark to read as an accent on the night background`,
        );
      }
    }
  });

  it("repaints the whole cabin per theme, at readable contrast", () => {
    // A theme that only moves accent tokens is a trim package. Every
    // palette must bring its own backdrop (all nine distinct per mode),
    // cards that lift off it, and ink + accents that stay readable on it.
    const luminance = (hex: string): number => {
      const ch = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const contrast = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    for (const mode of ["night", "paper"] as const) {
      const backdrops = new Set(PALETTES.map((palette) => palette[mode].bg));
      assert.equal(backdrops.size, PALETTES.length, `${mode} backdrops must differ per palette`);
    }
    for (const palette of PALETTES) {
      for (const mode of ["night", "paper"] as const) {
        const colors = palette[mode];
        assert.notEqual(colors.surface, colors.bg, `${palette.id} ${mode} cards must lift off the backdrop`);
        assert.ok(
          contrast(colors.ink, colors.bg) >= 7,
          `${palette.id} ${mode} ink on backdrop contrast ${contrast(colors.ink, colors.bg).toFixed(1)} < 7`,
        );
        for (const accent of [colors.primary, colors.secondary]) {
          assert.ok(
            contrast(accent, colors.bg) >= 3,
            `${palette.id} ${mode} accent ${accent} on backdrop ${colors.bg} contrast ${contrast(accent, colors.bg).toFixed(1)} < 3`,
          );
        }
      }
    }
  });

  it("keeps the two apps' theme switchers independent", () => {
    // VANTA (store) and Fleet Ledger are separate apps sharing one origin,
    // so their theme choices must never cross over: picking a palette or
    // flipping night/paper in one app writes ONLY that app's storage keys.
    // useTheme.ts cannot be imported under plain node (next/navigation),
    // so lock the namespacing at the source, the same way globals.css is
    // locked above.
    const hook = fs.readFileSync(new URL("../src/hooks/useTheme.ts", import.meta.url), "utf8");
    // The route decides the app scope.
    assert.match(hook, /startsWith\("\/store"\) \? "store" : "fleet"/);
    // Mode and palette keys are suffixed with the scope, so the store's
    // keys can never collide with the fleet's.
    assert.match(hook, /`\$\{LEGACY_MODE_KEY\}:\$\{scope\}`/);
    assert.match(hook, /`\$\{LEGACY_PALETTE_KEY\}:\$\{scope\}`/);
    // Writes always go through the scoped keys.
    assert.match(hook, /localStorage\.setItem\(modeKey\(scope\)/);
    assert.match(hook, /localStorage\.setItem\(paletteKey\(scope\)/);
    // The landings differ per app: store keeps the house Vanta identity,
    // fleet opens in Neon. A stored choice always beats the fallback.
    assert.match(hook, /startsWith\("\/store"\) \? DEFAULT_PALETTE : FLEET_DEFAULT_PALETTE/);
    assert.notEqual(DEFAULT_PALETTE, FLEET_DEFAULT_PALETTE);
    assert.ok(PALETTE_IDS.includes(FLEET_DEFAULT_PALETTE));
  });

  it("removes the old green accent from the stylesheet", () => {
    for (const color of ["#74f0b4", "#2fbf82", "#0a7a4e", "#08603d", "#d8ffe8", "#baffd9"]) {
      assert.ok(!css.toLowerCase().includes(color), `old green ${color} still in globals.css`);
    }
  });
});
