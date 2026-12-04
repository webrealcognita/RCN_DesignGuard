import { experimental_extendTheme as extendTheme } from "@mui/material/styles";
import { tokens } from "./tokens";

const palette = (t: Record<string, string>, primary: string) => ({
  primary: { main: primary },
  secondary: { main: t.review },
  error: { main: t.fail },
  warning: { main: t.verify },
  success: { main: t.pass },
  background: { default: t.ground, paper: t.surface },
  text: { primary: t.text, secondary: t.muted },
  divider: t.border,
});

const light = tokens.light;
const dark = { ...tokens.light, ...tokens.dark };

export const theme = extendTheme({
  colorSchemes: {
    light: { palette: palette(light, light.teal) },
    dark: { palette: palette(dark, dark.link) },
  },
  typography: { fontFamily: light.font },
  shape: { borderRadius: 8 },
  components: {
    MuiPaper: { styleOverrides: { rounded: { borderRadius: 14 } } },
    MuiCard: { styleOverrides: { root: { borderRadius: 14 } } },
  },
});

// shadows[1] = DesignGuard card shadow; the CSS variable switches with light/dark.
theme.shadows[1] = "var(--shadow)";
