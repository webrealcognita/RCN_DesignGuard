import type { Config } from "tailwindcss";
import { tokens } from "./src/theme/tokens";

const colors = Object.fromEntries(
  Object.entries(tokens.light)
    .filter(([, v]) => v.startsWith("#") || v.startsWith("rgba("))
    .map(([k]) => [k, `var(--${k})`]),
);

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: ["selector", '[data-theme="dark"]'],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors,
      fontFamily: { sans: ["var(--font)"], mono: ["var(--mono)"] },
    },
  },
};

export default config;
