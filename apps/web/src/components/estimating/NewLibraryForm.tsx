"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Row, useEstCall } from "@/components/estimating/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";

export default function NewLibraryForm() {
  const router = useRouter();
  const { call, busy, error } = useEstCall();
  const [client, setClient] = useState("");
  const [region, setRegion] = useState("");
  async function create() {
    const out = await call<{ id: string }>("rate-libraries", { client: client.trim(), region: region.trim() });
    if (out) router.push(`/estimating/rates/${out.id}`);
  }
  return (
    <Box sx={{ display: "grid", gap: 2 }}>
      {error && <Alert severity="error">{error}</Alert>}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))" }}>
        <Field id="lib-new-client" label="Client" value={client} onChange={setClient} maxLength={150} required />
        <Field id="lib-new-region" label="Region" value={region} onChange={setRegion} maxLength={50} />
      </Box>
      <Row>
        <AppButton variant="primary" onClick={create} disabled={client.trim().length < 2 || !!busy}>{busy ? "Creating…" : "New rate library"}</AppButton>
      </Row>
    </Box>
  );
}
