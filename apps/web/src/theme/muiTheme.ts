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
    // Alerts in the DesignGuard status colours (CSS variables, so light and dark both read).
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 12, border: "1px solid", padding: "10px 16px", fontSize: 14, lineHeight: 1.5, color: "var(--text)",
          alignItems: "flex-start", "& .MuiAlert-message": { padding: "2px 0", minWidth: 0 }, "& .MuiAlert-icon": { padding: "3px 0", opacity: 1 },
        },
        standardSuccess: { backgroundColor: "var(--pass-bg)", borderColor: "var(--pass-line)", "& .MuiAlert-icon": { color: "var(--pass)" } },
        standardError: { backgroundColor: "var(--fail-bg)", borderColor: "var(--fail-line)", "& .MuiAlert-icon": { color: "var(--fail)" } },
        standardWarning: { backgroundColor: "var(--verify-bg)", borderColor: "var(--verify-line)", "& .MuiAlert-icon": { color: "var(--verify)" } },
        standardInfo: {
          backgroundColor: "var(--teal-soft)", borderColor: "color-mix(in srgb, var(--link) 22%, transparent)",
          "& .MuiAlert-icon": { color: "var(--link)" },
        },
      },
    },
  },
});

// shadows[1] = DesignGuard card shadow; the CSS variable switches with light/dark.
theme.shadows[1] = "var(--shadow)";
