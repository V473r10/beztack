import type { ThemeInfo } from "@/lib/theme-loader";

export type SwatchColors = Pick<
  ThemeInfo["preview"],
  "background" | "primary" | "secondary" | "accent"
>;

/** Four colors of a theme side by side. Decorative: the theme's name goes next to it. */
export function ThemeSwatches({ colors }: { colors: SwatchColors }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 border border-input">
      {[colors.background, colors.primary, colors.secondary, colors.accent].map((color, index) => (
        // The four are fixed and two may be the same color, so their place is the key.
        <span className="size-5" key={index} style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}
