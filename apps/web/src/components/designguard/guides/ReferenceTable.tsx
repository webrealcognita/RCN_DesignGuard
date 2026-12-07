"use client";

import Box from "@mui/material/Box";
import { useState } from "react";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { useToast } from "@/components/ui/Toast";
import { dgCall, keyLabel, unitSuffix } from "@/lib/dgGuides";
import type { DgReference, DgReferenceItem } from "@/lib/dgTypes";
import { Tag } from "../StatusTag";
import { ConfirmDialog, GuideSelect, useGuideAction } from "./shared";

const partOf = (c: string) => (parseFloat(c.replace(/^R-?MD/, "R").slice(1)) <= 25 ? "B" : "C");

const conditionText = (c: Record<string, number>) =>
  Object.entries(c).map(([k, v]) => `${k.replace("_", " ")} ≤ ${v === 999 ? "any" : v}`).join(", ");

export default function ReferenceTable({ reference, canVerify, userName }: { reference: DgReference; canVerify: boolean; userName: string }) {
  const [code, setCode] = useState("R40");
  const [confirm, setConfirm] = useState(false);
  const [toast, show] = useToast();
  const { run, busy, error, setError } = useGuideAction();

  const codes = Array.from(new Set(reference.items.map((i) => i.code).filter((c): c is string => !!c)));
  const items = reference.items.filter(
    (i: DgReferenceItem) => (i.code === code || i.part === partOf(code)) && !(i.conditions?.wall_length && i.conditions.wall_length !== 9),
  );
  const lib = reference.library;

  const verify = () =>
    run(async () => (await dgCall("reference/wa-rcodes/verify", "POST", { by: "" })).error ?? null, () => {
      setConfirm(false);
      show("Reference library verified.");
    });

  return (
    <>
      <SectionCard
        title="Reference values"
        subtitle="Tables 2a/2b are shown for walls up to 9 m long; longer walls use the matching column of the table."
        actions={
          <>
            {reference.verified ? (
              <Tag tone="pass">Verified by {lib.verified_by} · {lib.verified_on}</Tag>
            ) : (
              <Tag tone="verify">Not verified</Tag>
            )}
            {canVerify && !reference.verified && (
              <AppButton variant="primary" size="small" onClick={() => { setError(null); setConfirm(true); }} startIcon={<Icon name="shieldCheck" size={16} />}>
                Verify reference library
              </AppButton>
            )}
          </>
        }
      >
        <Box sx={{ maxWidth: 280, mb: 2.5 }}>
          <GuideSelect id="ref-code" label="Density code" value={code} onChange={setCode} options={codes.map((c) => ({ value: c, label: c }))} />
        </Box>
        {!reference.verified && (
          <Box sx={{ mb: 2, fontSize: 13.5, color: "var(--muted)" }}>Editing any value clears verification.</Box>
        )}
        {items.length === 0 ? (
          <EmptyState icon="rules" title="No values for this density code" body="Choose another code." />
        ) : (
          <TableScroll minWidth={640} label="R-Codes reference values">
            <Box component="table" sx={tableSx}>
              <thead>
                <tr><th>Item</th><th>Value</th><th>Applies</th><th>Source</th></tr>
              </thead>
              <tbody>
                {items.map((i, n) => (
                  <tr key={`${i.key}-${i.code ?? i.part}-${n}`}>
                    <td>
                      <Box sx={{ fontWeight: 700, color: "var(--heading)" }}>{keyLabel(i.key)}</Box>
                      {i.conditions && <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{conditionText(i.conditions)}</Box>}
                    </td>
                    <td>
                      <Box component="b">{i.value}{unitSuffix(i.unit)}</Box>{" "}
                      <Box component="span" sx={{ fontSize: 12.5, color: "var(--muted)" }}>{i.op}</Box>
                    </td>
                    <td>{i.code ?? `Part ${i.part}`}</td>
                    <td>
                      {i.table} · p.{i.page}
                      <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>{i.clause}</Box>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </TableScroll>
        )}
      </SectionCard>
      <ConfirmDialog
        open={confirm}
        title="Verify the R-Codes reference library?"
        body="You confirm these values match the operative R-Codes Volume 1. Guides can be decided once this is verified."
        confirmLabel="Verify"
        userName={userName}
        busy={busy}
        error={error}
        onClose={() => setConfirm(false)}
        onConfirm={verify}
      />
      {toast}
    </>
  );
}
