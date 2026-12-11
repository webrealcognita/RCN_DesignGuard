"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import NextLink from "next/link";
import { useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import KpiTile from "@/components/ui/KpiTile";
import { guideCells, guideLocks, guideNext, isDecided } from "@/lib/dgGuides";
import type { DgGuide } from "@/lib/dgTypes";
import NextStepBanner from "../NextStepBanner";
import GuideHeader from "./GuideHeader";
import PublishTab from "./PublishTab";
import ResultsTab from "./ResultsTab";
import RowsTab from "./RowsTab";

export type GuideTab = "rows" | "results" | "publish";
const TABS: [GuideTab, string][] = [["rows", "Rows"], ["results", "Check results"], ["publish", "Publish"]];

export default function GuideView({
  g, states, keys, refVerified, canVerify, canPublish, userName, initialTab, canViewLibrary = false,
}: {
  g: DgGuide; states: Record<string, string>; keys: string[]; refVerified: boolean;
  canVerify: boolean; canPublish: boolean; userName: string; initialTab: GuideTab; canViewLibrary?: boolean;
}) {
  const [picked, setTab] = useState<GuideTab>(initialTab);
  const locks = guideLocks(g);
  const next = guideNext(g, refVerified);
  const tab: GuideTab = locks[picked] ? "rows" : picked;
  const cells = guideCells(g);
  const checked = cells.filter((c) => c.res);
  const count = (s: string) => checked.filter((c) => c.res!.status === s).length;
  const judgement = count("needs_judgement") + count("not_in_reference");
  const decided = checked.filter(isDecided).length;
  const toResults = () => setTab("results");

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Box>
        <GuideHeader g={g} states={states} canVerify={canVerify} userName={userName} onChecked={toResults} />
      </Box>

      {!refVerified && (
        <Alert severity="warning">
          The R-Codes reference is not yet verified. Results are shown, but figures can&apos;t be decided until a reviewer verifies the reference library.{" "}
          <NextLink href="/designguard/guides/reference">Open the reference</NextLink>
        </Alert>
      )}

      {g.readable && g.ocr && (
        <Alert severity="warning" title="Read by OCR">
          This PDF has no text layer, so DesignGuard read it from the page images. OCR can misread figures and words: check every row against the PDF before confirming the rows, or upload a text-based PDF of the guide.
        </Alert>
      )}

      {!g.readable ? (
        <EmptyState icon="alert" role="alert" title="Text not readable" body="DesignGuard could not read text from this PDF (it may be a scan). Upload a text-based PDF of the guide." />
      ) : g.rows.length === 0 ? (
        <EmptyState icon="alert" role="alert" title="No guide table found" body="DesignGuard reads tables whose columns are density codes (R20, R40), lot types with a code range (R40–R60) or a key rule. Re-export the guide with one of those layouts, or check it against the PDF directly." />
      ) : (
        <>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
            <KpiTile label="Matches R-Codes" value={count("match")} tone="PASS" />
            <KpiTile label="Differs" value={count("mismatch")} tone="FAIL" />
            <KpiTile label="Source needed" value={count("source_needed")} tone="VERIFY" />
            <KpiTile label="Needs judgement" value={judgement} tone="REVIEW" />
            <KpiTile label="Checklist (no figure)" value={count("checklist")} />
            <KpiTile label="Decided" value={`${decided}/${checked.length}`} />
          </Box>

          <NextStepBanner
            title={next.title}
            text={next.text}
            actionLabel={next.tab && next.tab !== tab ? `Go to ${TABS.find(([k]) => k === next.tab)![1]}` : undefined}
            onAction={() => next.tab && setTab(next.tab)}
          />

          <Box role="tablist" aria-label="Guide sections" sx={{ display: "flex", gap: 0.5, overflowX: "auto", borderBottom: "1px solid var(--border)" }}>
            {TABS.map(([k, l], i) => (
              <Box
                key={k} component="button" type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="guide-panel" onClick={() => setTab(k)}
                disabled={!!locks[k]} title={locks[k] ?? undefined} aria-label={locks[k] ? `${i + 1}. ${l}: locked. ${locks[k]}` : undefined}
                sx={{
                  "&:disabled": { cursor: "not-allowed", opacity: 0.5 },
                  appearance: "none", background: "none", border: 0, cursor: "pointer", px: 2, py: 1.25, fontSize: 14.5, fontWeight: 700, whiteSpace: "nowrap",
                  color: tab === k ? "var(--link)" : "var(--muted)", borderBottom: "2px solid", borderColor: tab === k ? "var(--teal)" : "transparent", mb: "-1px",
                  fontFamily: "inherit", "&:hover": { color: "var(--heading)" }, "&:focus-visible": { outline: "2px solid var(--teal)", outlineOffset: -2 },
                }}
              >
                {i + 1}. {l}
              </Box>
            ))}
          </Box>

          <Box role="tabpanel" id="guide-panel" aria-labelledby={`tab-${tab}`} sx={{ minWidth: 0 }}>
            {tab === "rows" && <RowsTab key={g.rows_confirmed_on ?? "new"} g={g} keys={keys} canVerify={canVerify} onConfirmed={toResults} />}
            {tab === "results" && <ResultsTab g={g} canDecide={canVerify && refVerified} userName={userName} canViewLibrary={canViewLibrary} />}
            {tab === "publish" && <PublishTab g={g} canPublish={canPublish} refVerified={refVerified} userName={userName} />}
          </Box>
        </>
      )}
    </Box>
  );
}
