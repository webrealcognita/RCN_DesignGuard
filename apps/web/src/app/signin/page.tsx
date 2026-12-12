import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth/safeNext";
import { getSession } from "@/lib/auth/session";
import SignInForm from "./SignInForm";

export const metadata = { title: "Sign in · RDMS Modules" };
export const dynamic = "force-dynamic";

const points = [
  { d: "M12 21s7-4.5 7-11a7 7 0 1 0-14 0c0 6.5 7 11 7 11z M12 10m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0", t: "Every finding cites the rule, the clause and its spot on the sheet." },
  { d: "M9 3h6v3H9z M7 4.5H5V21h14V4.5h-2 M9 11h6M9 15h6M9 19h3", t: "Client markups become a change register, approved before drafting starts." },
  { d: "M12 3 2.5 20h19z M12 10v4M12 17v.01", t: "Anything unclear is flagged for a person, never assumed to pass." },
  { d: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z M9 12l2 2 4-4", t: "Rules and releases are signed off by named reviewers." },
];

const modules = ["DesignGuard", "AI Quality Gate"];

const lightOnly = { display: "block", "[data-theme=dark] &": { display: "none" } };
const darkOnly = { display: "none", "[data-theme=dark] &": { display: "block" } };

function Logo({ width }: { width: number }) {
  /* eslint-disable @next/next/no-img-element */
  return (
    <>
      <Box component="img" src="/brand/realcognita-midnight.png" alt="Realcognita" width={width} sx={{ ...lightOnly, height: "auto" }} />
      <Box component="img" src="/brand/realcognita-white.png" alt="" aria-hidden width={width} sx={{ ...darkOnly, height: "auto" }} />
    </>
  );
}

export default async function SignInPage({ searchParams }: { searchParams: { next?: string | string[] } }) {
  const next = safeNext(searchParams.next);
  if (await getSession()) redirect(next);

  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0,1.1fr) minmax(0,1fr)" }, minHeight: "100dvh" }}>
      <Box
        component="section"
        aria-label="About the platform"
        sx={{
          display: { xs: "none", md: "grid" },
          gridTemplateRows: "auto 1fr",
          gap: 4,
          position: "relative",
          overflow: "hidden",
          background: "var(--hero-bg)",
          color: "var(--hero-text)",
          borderRight: "1px solid var(--hero-border)",
          p: "clamp(28px, 4vw, 56px)",
        }}
      >
        <Box
          component="svg"
          viewBox="0 0 200 200"
          aria-hidden
          sx={{ position: "absolute", right: -140, bottom: -140, width: 560, height: 560, fill: "none", strokeWidth: 5, pointerEvents: "none" }}
        >
          <path d="M100 8 182 55v90l-82 47-82-47V55z" stroke="#2DD67F" strokeOpacity=".12" />
          <path d="M108 52 150 76 108 100 66 76z" stroke="#2DD67F" strokeOpacity=".16" />
          <path d="M108 78 150 102 108 126 66 102z" stroke="#00A59E" strokeOpacity=".16" />
          <path d="M108 104 150 128 108 152 66 128z" stroke="#00A59E" strokeOpacity=".16" />
        </Box>
        <Box><Logo width={180} /></Box>
        <Box sx={{ position: "relative", display: "grid", gap: 4, alignContent: "center", maxWidth: 560 }}>
          <Box sx={{ display: "grid", gap: "14px" }}>
            <Typography sx={{ color: "var(--hero-eyebrow)", fontSize: 12.5, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase" }}>
              Built for Australian residential builders
            </Typography>
            <Typography
              component="h1"
              sx={{ fontSize: "clamp(30px, 3.1vw, 44px)", fontWeight: 800, letterSpacing: "-.035em", lineHeight: 1.08 }}
            >
              <Box component="span" sx={{ display: "block" }}>Every drawing checked.</Box>
              Every change{" "}
              <Box
                component="em"
                sx={{ fontStyle: "normal", background: "var(--grad)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}
              >
                accounted for.
              </Box>
            </Typography>
            <Typography sx={{ color: "var(--hero-muted)", fontSize: 16, maxWidth: "48ch" }}>
              Planning checks against national, state, council, estate and builder rules, and every client redline tracked from markup to sign-off.
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: "8px", mt: "4px" }}>
              {modules.map((m) => (
                <Box
                  key={m}
                  sx={{
                    display: "inline-flex", alignItems: "center", gap: "8px", px: "12px", py: "5px", borderRadius: "999px",
                    border: "1px solid var(--hero-border)", bgcolor: "color-mix(in srgb, var(--teal-soft) 55%, transparent)",
                    fontSize: 13, fontWeight: 600, color: "var(--hero-text)",
                  }}
                >
                  <Box component="span" aria-hidden sx={{ width: 7, height: 7, borderRadius: "50%", background: "var(--grad)" }} />
                  {m}
                </Box>
              ))}
            </Box>
          </Box>
          <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: "14px" }}>
            {points.map((p) => (
              <Box component="li" key={p.t} sx={{ display: "flex", alignItems: "center", gap: "14px", fontSize: 15 }}>
                <Box
                  sx={{
                    flex: "none", width: 34, height: 34, borderRadius: "10px", display: "grid", placeItems: "center",
                    background: "linear-gradient(135deg, rgba(0,165,158,.16), rgba(45,214,127,.16))",
                  }}
                >
                  <Box
                    component="svg"
                    viewBox="0 0 24 24"
                    aria-hidden
                    sx={{ width: 16, height: 16, fill: "none", stroke: "var(--hero-eyebrow)", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }}
                  >
                    <path d={p.d} />
                  </Box>
                </Box>
                {p.t}
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      <Box component="main" sx={{ display: "grid", gridTemplateRows: { xs: "auto 1fr auto", md: "1fr auto" }, p: "20px clamp(16px, 3vw, 32px)", background: "var(--page-bg)" }}>
        <Box sx={{ display: { xs: "block", md: "none" } }}><Logo width={150} /></Box>
        <Box sx={{ display: "grid", placeItems: "center", py: 3 }}>
          <Box
            sx={{
              width: "100%", maxWidth: 420, bgcolor: "var(--surface)", border: "1px solid var(--border)", borderRadius: "18px",
              boxShadow: "0 1px 2px rgba(7,23,28,.05), 0 30px 60px rgba(7,23,28,.10)",
              p: { xs: "32px 22px", sm: "40px 36px" }, display: "grid", gap: "22px", position: "relative", overflow: "hidden",
              "&::before": { content: '""', position: "absolute", inset: "0 0 auto", height: 3, background: "linear-gradient(90deg, #00A59E, #2DD67F, #00A59E)" },
            }}
          >
            <Box
              sx={{
                width: 56, height: 56, borderRadius: "16px", display: "grid", placeItems: "center", bgcolor: "var(--teal-soft)", justifySelf: "center",
                boxShadow: "0 0 0 6px color-mix(in srgb, var(--teal-soft) 45%, transparent)",
              }}
            >
              <Box component="img" src="/brand/realcognita-mark.png" alt="" width={30} sx={{ height: "auto" }} />
            </Box>
            <Box sx={{ textAlign: "center" }}>
              <Typography component="h2" sx={{ fontSize: 27, fontWeight: 800, letterSpacing: "-.025em", color: "var(--heading)" }}>
                Sign in to RDMS Modules
              </Typography>
              <Typography sx={{ mt: 0.75, color: "var(--muted)", fontSize: 15 }}>Use your Realcognita email and password.</Typography>
            </Box>
            <SignInForm next={next} />
            <Typography sx={{ fontSize: 12, color: "var(--muted)", textAlign: "center", pt: "16px", borderTop: "1px solid var(--border)" }}>Controlled pilot · sample or sanitised drawings only</Typography>
          </Box>
        </Box>
        <Typography sx={{ textAlign: "center", fontSize: 12, color: "var(--muted)" }}>Realcognita · RDMS Modules</Typography>
      </Box>
    </Box>
  );
}
