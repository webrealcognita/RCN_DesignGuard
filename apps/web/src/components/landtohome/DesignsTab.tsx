"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { EstSelect, Muted, Row } from "@/components/estimating/shared";
import { DESIGN_COLOR } from "@/components/landtohome/shared";
import Chip from "@/components/qualitygate/Chip";
import AppButton from "@/components/ui/AppButton";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { money, qty } from "@/lib/estFormat";
import type { AssessmentDetail, Consent, L2hAiStatus } from "@/lib/l2hTypes";

const R = { textAlign: "right" as const, whiteSpace: "nowrap" as const };
const CONSENT: Record<Consent, string> = {
  NONE: "No AI (client has not agreed)", LOCAL: "AI on our own computers only", EXTERNAL: "AI on our computers or Claude",
};

export default function DesignsTab({ a, canEdit, dirty, busy, ai, onRun, onChoose, onConsent, onExplain, onStop }: {
  a: AssessmentDetail; canEdit: boolean; dirty: boolean; busy: string | null; ai: L2hAiStatus | null;
  onRun: () => void; onChoose: (name: string) => void; onConsent: (c: Consent) => void; onExplain: () => void; onStop: () => void;
}) {
  const r = a.result;
  const note = a.ai_note;
  return (
    <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <SectionCard
        title="Match designs to the lot"
        subtitle="Every design in the range is placed on the lot (and mirrored where allowed), checked against the limits and priced with the site allowances."
        actions={canEdit && (
          <AppButton variant="primary" onClick={onRun} disabled={!!busy || dirty}>{busy === "run" ? "Matching…" : r ? "Match again" : "Match designs"}</AppButton>
        )}
      >
        {dirty && <Alert severity="info">Save your changes first, then match.</Alert>}
        {r && a.result_stale && <Alert severity="warning">The lot changed since this match. Match again before relying on it.</Alert>}
        {!r ? <Muted>No match yet.</Muted> : (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
            {a.summary && (
              <Box>
                <Box sx={{ fontWeight: 700, color: "var(--heading)", mb: 0.5 }}>{a.summary.headline}</Box>
                <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 14 }}>{a.summary.points.map((p) => <li key={p}>{p}</li>)}</Box>
              </Box>
            )}
            <TableScroll minWidth={820} label="Designs">
              <Box component="table" sx={tableSx}>
                <thead>
                  <tr><th style={{ minWidth: 170 }}>Design</th><th>Result</th><th style={R}>Indicative build</th><th style={R}>Earthworks</th><th style={R}>Coverage</th><th>Why</th><th /></tr>
                </thead>
                <tbody>
                  {r.results.map((d) => {
                    const chosen = a.chosen?.name === d.product.name;
                    return (
                      <tr key={d.product.name}>
                        <td>
                          <Box sx={{ fontWeight: 600 }}>{d.product.name}</Box>
                          <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>
                            {d.product.width} × {d.product.depth} m · {d.product.beds} bed · {d.product.storeys} storey{d.product.storeys === 1 ? "" : "s"}
                          </Box>
                        </td>
                        <td><Chip color={DESIGN_COLOR[d.status]}>{d.status_text}</Chip></td>
                        <td style={R}>{d.best ? money(d.best.build) : "—"}{d.range && <Box sx={{ fontSize: 12, color: "var(--muted)" }}>{money(d.range[0])} to {money(d.range[1])}</Box>}</td>
                        <td style={R}>{d.best?.earthworks ? money(d.best.earthworks.cost) : d.best ? money(d.best.breakdown.earthworksOrSlope) : "—"}</td>
                        <td style={R}>{qty(d.coverage)}%</td>
                        <td style={{ fontSize: 13 }}>{d.failures.length ? d.failures.join(" ") : d.best ? `${d.best.side} living${d.best.mirrored ? ", mirrored" : ""}` : ""}</td>
                        <td>
                          {chosen ? <Chip color="var(--teal)">Chosen</Chip> : canEdit && d.best && (
                            <AppButton onClick={() => onChoose(d.product.name)} disabled={!!busy}>Choose</AppButton>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Box>
            </TableScroll>
            {a.chosen && a.chosen_stale && <Alert severity="warning">The chosen design came from an older match: choose again after matching.</Alert>}
            <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 13, color: "var(--muted)" }}>{r.warnings.map((w) => <li key={w}>{w}</li>)}</Box>
            <Muted>{r.disclaimer} Range: {r.catalogue.name} v{r.catalogue.version}. Matched by {r.run_by}.</Muted>
          </Box>
        )}
      </SectionCard>

      <SectionCard title="AI explanation" subtitle="An AI opinion on the trade-offs, from the numbers above only (no address, no client name). People decide.">
        {!ai?.ready ? <Muted>{ai?.reason ?? "AI is not connected."}</Muted> : (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
            <Row>
              <Box sx={{ minWidth: 300 }}>
                <EstSelect id="l2h-consent" label="AI use agreed with the client" value={a.ai_consent_scope} disabled={!canEdit}
                  onChange={(v) => onConsent(v as Consent)} options={(Object.keys(CONSENT) as Consent[]).map((k) => ({ value: k, label: CONSENT[k] }))} />
              </Box>
              {canEdit && (note?.status === "RUNNING"
                ? <AppButton onClick={onStop} disabled={!!busy}>Stop</AppButton>
                : <AppButton onClick={onExplain} disabled={!!busy || !r || a.result_stale || a.ai_consent_scope === "NONE"}>Ask the AI to explain</AppButton>)}
            </Row>
          </Box>
        )}
        {note && (
          <Box sx={{ display: "grid", gap: 1, mt: 2 }}>
            {note.status === "RUNNING" && <Alert severity="info">The AI is reading the match… refresh in a minute.</Alert>}
            {note.status === "FAILED" && <Alert severity="error">The AI could not answer: {note.error}</Alert>}
            {note.status === "DONE" && (
              <>
                {a.ai_stale && <Alert severity="warning">This explanation is about an older match.</Alert>}
                <Alert severity="info">AI opinion only, not advice or an approval. Check it against the table.</Alert>
                <Box sx={{ fontSize: 14.5 }}>{note.summary}</Box>
                {[["Trade-offs", note.trade_offs], ["Missing evidence", note.missing_evidence], ["Next steps", note.next_steps]].map(([t, list]) =>
                  (list as string[] | undefined)?.length ? (
                    <Box key={t as string}><Box sx={{ fontWeight: 700, fontSize: 13.5 }}>{t as string}</Box>
                      <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 13.5 }}>{(list as string[]).map((x) => <li key={x}>{x}</li>)}</Box></Box>
                  ) : null)}
                <Muted>{note.provider} {note.model} · asked by {note.started_by}</Muted>
              </>
            )}
          </Box>
        )}
      </SectionCard>
    </Box>
  );
}
