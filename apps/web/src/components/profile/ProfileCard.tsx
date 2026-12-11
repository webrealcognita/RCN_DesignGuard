"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import OutlinedInput from "@mui/material/OutlinedInput";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import AppButton from "@/components/ui/AppButton";
import { fieldSx, FormField } from "@/components/ui/fields";
import SectionCard from "@/components/ui/SectionCard";
import { useToast } from "@/components/ui/Toast";
import { initials, NAME_MAX, validateDisplayName } from "@/lib/profile";

const chipSx = {
  display: "inline-flex", alignItems: "center", px: 1.25, py: 0.4, borderRadius: "999px", fontSize: 12.5, fontWeight: 650,
  color: "var(--link)", bgcolor: "var(--teal-soft)",
} as const;

/** Identity card (avatar, name, email, role) and the display-name form. */
export default function ProfileCard({
  name, email, roleName, permissions,
}: {
  name: string;
  email: string;
  roleName: string;
  permissions: string[];
}) {
  const router = useRouter();
  const [toast, show] = useToast();
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const preview = value.trim() || name;
  const dirty = value.replace(/\s+/g, " ").trim() !== name;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const v = validateDisplayName(value);
    if (!v.ok) return setError(v.error);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/me", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: v.value }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof body?.error === "string" ? body.error : `Your name could not be saved (${res.status}).`);
      } else {
        setValue(body.name);
        show("Name updated");
        start(() => router.refresh());
      }
    } catch {
      setError("Could not reach the platform. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0, gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1fr) minmax(0, 1fr)" }, alignItems: "start" }}>
      {toast}
      <Box
        sx={{
          gridColumn: "1 / -1",
          position: "relative", overflow: "hidden", borderRadius: "20px", p: { xs: 2.5, sm: 3.5 }, color: "#fff",
          background: "linear-gradient(135deg, #07171C 0%, #0B3B40 55%, #00A59E 140%)",
          boxShadow: "0 24px 48px rgba(7,23,28,.18)",
        }}
      >
        <Box aria-hidden sx={{ position: "absolute", right: -60, top: -60, width: 220, height: 220, borderRadius: "50%", background: "radial-gradient(circle, rgba(45,214,127,.35), transparent 70%)" }} />
        <Box sx={{ position: "relative", display: "flex", alignItems: "center", gap: { xs: 2, sm: 3 }, flexWrap: "wrap" }}>
          <Box
            aria-hidden
            sx={{
              width: 76, height: 76, borderRadius: "50%", flex: "none", display: "grid", placeItems: "center",
              fontSize: 26, fontWeight: 800, color: "#07171C", background: "linear-gradient(135deg, #00A59E, #2DD67F)",
              boxShadow: "0 0 0 4px rgba(255,255,255,.14)",
            }}
          >
            {initials(preview)}
          </Box>
          <Box sx={{ minWidth: 0, flex: "1 1 240px" }}>
            <Box component="h2" sx={{ m: 0, fontSize: { xs: 22, sm: 26 }, fontWeight: 750, lineHeight: 1.2, overflowWrap: "anywhere" }}>
              {preview}
            </Box>
            <Box sx={{ mt: 0.5, fontSize: 14, opacity: 0.8, overflowWrap: "anywhere" }}>{email}</Box>
            <Box sx={{ mt: 1.25, display: "inline-flex", px: 1.25, py: 0.4, borderRadius: "999px", fontSize: 12.5, fontWeight: 700, bgcolor: "rgba(255,255,255,.14)" }}>
              {roleName}
            </Box>
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, auto))", gap: { xs: 1, sm: 2 }, flex: { xs: "1 1 100%", md: "none" } }}>
            {[
              { label: "Role", value: roleName },
              { label: "Permissions", value: String(permissions.length) },
              { label: "Account", value: "Active" },
            ].map((f) => (
              <Box key={f.label} sx={{ minWidth: { xs: 0, md: 110 }, px: { xs: 1.25, sm: 2 }, py: 1.5, borderRadius: "14px", bgcolor: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.12)" }}>
                <Box sx={{ fontSize: { xs: 10, sm: 11.5 }, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", opacity: 0.7, overflowWrap: "anywhere" }}>{f.label}</Box>
                <Box sx={{ mt: 0.5, fontSize: { xs: 15, sm: 18 }, fontWeight: 750, overflowWrap: "anywhere" }}>{f.value}</Box>
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      <SectionCard title="Display name" subtitle="Shown in the sidebar, on activity and on new sign-offs. Sign-offs already recorded keep the name used at the time.">
        <Box component="form" onSubmit={save} noValidate sx={{ display: "grid", gap: 2 }}>
          <FormField id="profile-name" label="Name" hint={`${value.trim().length} / ${NAME_MAX}`}>
            <OutlinedInput
              id="profile-name" value={value} onChange={(e) => setValue(e.target.value)} sx={fieldSx}
              inputProps={{ maxLength: NAME_MAX, autoComplete: "name" }}
            />
          </FormField>
          {error && <Alert severity="error">{error}</Alert>}
          <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
            <AppButton type="submit" variant="primary" loading={busy || pending} disabled={!dirty}>Save name</AppButton>
            {dirty && <AppButton onClick={() => { setValue(name); setError(null); }} disabled={busy}>Cancel</AppButton>}
          </Box>
        </Box>
      </SectionCard>

      <SectionCard title="Access" subtitle="What your role lets you do. Your administrator manages roles.">
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {permissions.length ? permissions.map((p) => <Box key={p} component="span" sx={chipSx}>{p}</Box>) : (
            <Box sx={{ fontSize: 14, color: "var(--muted)" }}>No permissions yet.</Box>
          )}
        </Box>
      </SectionCard>
    </Box>
  );
}
