"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Row } from "@/components/estimating/shared";
import { grid, useL2hCall } from "@/components/landtohome/shared";
import { Field } from "@/components/qualitygate/inputs";
import AppButton from "@/components/ui/AppButton";

/** A new, empty product range (designs are added on its page). */
export default function NewRangeForm() {
  const router = useRouter();
  const { call, busy, error } = useL2hCall();
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  async function create() {
    const out = await call<{ id: string }>("catalogues", { name: name.trim(), client: client.trim(), products: [] }, "POST", "new");
    if (out) router.push(`/land-to-home/ranges/${out.id}`);
  }
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {error && <Alert severity="error">{error}</Alert>}
      <Box sx={grid(260)}>
        <Field id="range-name" label="Range name" value={name} onChange={setName} maxLength={120} />
        <Field id="range-client" label="Builder or client" value={client} onChange={setClient} maxLength={150} />
      </Box>
      <Row><AppButton variant="primary" onClick={create} disabled={!!busy || name.trim().length < 3}>{busy ? "Creating…" : "Start range"}</AppButton></Row>
    </Box>
  );
}
