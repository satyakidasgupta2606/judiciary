// Generates the Material Design 3 colour scheme (light + dark) from the brand seed
// colour and writes it into src/styles/app.css between the GENERATED markers.
// Same algorithm as Material Theme Builder with "Color match" on (SchemeContent), so the
// brand orange stays recognisable; custom colours are
// harmonised with the seed. Regenerate the whole scheme when the brand changes (§3.10.1).
// Run: npm run gen:theme
import { readFileSync, writeFileSync } from "node:fs";
import {
  Hct,
  MaterialDynamicColors as Roles,
  SchemeContent,
  argbFromHex,
  customColor,
  hexFromArgb,
} from "@material/material-color-utilities";

const SEED_HEX = "#e8590c"; // the court app's brand orange
const CUSTOM_COLORS = [
  { name: "success", value: "#2e7d32" },
  { name: "warning", value: "#f0a500" },
];
const ROLES = [
  "primary",
  "onPrimary",
  "primaryContainer",
  "onPrimaryContainer",
  "secondary",
  "onSecondary",
  "secondaryContainer",
  "onSecondaryContainer",
  "tertiary",
  "onTertiary",
  "tertiaryContainer",
  "onTertiaryContainer",
  "error",
  "onError",
  "errorContainer",
  "onErrorContainer",
  "surface",
  "onSurface",
  "onSurfaceVariant",
  "surfaceDim",
  "surfaceBright",
  "surfaceContainerLowest",
  "surfaceContainerLow",
  "surfaceContainer",
  "surfaceContainerHigh",
  "surfaceContainerHighest",
  "outline",
  "outlineVariant",
  "inverseSurface",
  "inverseOnSurface",
  "inversePrimary",
  "scrim",
  "shadow",
];
const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function schemeVariables(isDark, indent) {
  const scheme = new SchemeContent(Hct.fromInt(argbFromHex(SEED_HEX)), isDark, 0);
  const values = Object.fromEntries(
    ROLES.map((role) => [kebab(role), hexFromArgb(Roles[role].getArgb(scheme))]),
  );
  for (const custom of CUSTOM_COLORS) {
    const group = customColor(argbFromHex(SEED_HEX), {
      name: custom.name,
      value: argbFromHex(custom.value),
      blend: true,
    });
    const tones = isDark ? group.dark : group.light;
    values[custom.name] = hexFromArgb(tones.color);
    values[`on-${custom.name}`] = hexFromArgb(tones.onColor);
    values[`${custom.name}-container`] = hexFromArgb(tones.colorContainer);
    values[`on-${custom.name}-container`] = hexFromArgb(tones.onColorContainer);
  }
  return {
    values,
    css: Object.entries(values)
      .map(([name, hex]) => `${indent}--md-${name}: ${hex};`)
      .join("\n"),
  };
}

// WCAG contrast check for the role pairs the UI uses (§3.10.7).
function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const PAIRS = [
  ["on-primary", "primary"],
  ["on-primary-container", "primary-container"],
  ["on-secondary-container", "secondary-container"],
  ["on-surface", "surface"],
  ["on-surface-variant", "surface"],
  ["on-surface-variant", "surface-container-highest"],
  ["on-error", "error"],
  ["on-error-container", "error-container"],
  ["on-success-container", "success-container"],
  ["on-warning-container", "warning-container"],
  ["primary", "surface"],
  ["error", "surface"],
];

const light = schemeVariables(false, "  ");
const dark = schemeVariables(true, "    ");
for (const [label, scheme] of [
  ["light", light.values],
  ["dark", dark.values],
]) {
  for (const [text, background] of PAIRS) {
    const ratio = contrast(scheme[text], scheme[background]);
    if (ratio < 4.5) throw new Error(`${label}: ${text} on ${background} is ${ratio.toFixed(2)}:1 (< 4.5)`);
  }
}

const block = `/* GENERATED: npm run gen:theme (seed ${SEED_HEX}, SchemeContent). Do not hand-edit. */
:root {
  color-scheme: light;
${light.css}
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
${dark.css}
  }
}
[data-theme="dark"] {
  color-scheme: dark;
${dark.css.replaceAll("\n    ", "\n  ").replace(/^ {4}/, "  ")}
}
/* END GENERATED */`;

const path = "src/styles/app.css";
const css = readFileSync(path, "utf8");
const start = css.indexOf("/* GENERATED");
const end = css.indexOf("/* END GENERATED */") + "/* END GENERATED */".length;
if (start < 0 || end < start) throw new Error("GENERATED markers not found in app.css");
writeFileSync(path, css.slice(0, start) + block + css.slice(end));
console.log("theme written; all checked pairs meet 4.5:1");
