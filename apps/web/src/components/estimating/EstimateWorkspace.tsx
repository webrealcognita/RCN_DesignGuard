"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { useCallback, useEffect, useState } from "react";
import ApproveTab from "@/components/estimating/ApproveTab";
import BoqTab from "@/components/estimating/BoqTab";
import DetailsTab from "@/components/estimating/DetailsTab";
import MeasurementsTab from "@/components/estimating/MeasurementsTab";
import RatesTab from "@/components/estimating/RatesTab";
import { Count, TabBar, useEstCall } from "@/components/estimating/shared";
import SuggestionsTab from "@/components/estimating/SuggestionsTab";
import VariationsTab from "@/components/estimating/VariationsTab";
import KpiTile from "@/components/ui/KpiTile";
import { money, moneyDelta, stateText } from "@/lib/estFormat";
import type { EstAiStatus, EstimateDetail, EstMetaInfo, RateLibrary } from "@/lib/estTypes";

export type DgFile = { id: string; name: string; pages: number };

/** Everything a tab needs: the estimate, the catalogue and the save/act calls (each returns the fresh estimate). */
export type EstCtx = {
  est: EstimateDetail;
  info: EstMetaInfo;
  canEdit: boolean;
  canReview: boolean;
  busy: string | null;
  setEst: (e: EstimateDetail) => void;
  /** PUT changes with the current version; true when saved. */
  update: (changes: Record<string, unknown>, tag: string) => Promise<boolean>;
  /** POST to `<estimate>/<path>` (or a full `/api/...` path); returns the response JSON. */
  act: <T = EstimateDetail>(path: string, body?: unknown, tag?: string, method?: string) => Promise<T | null>;
  refresh: () => Promise<void>;
};

type TabKey = "details" | "measures" | "rates" | "boq" | "variations" | "suggestions" | "approve";

export default function EstimateWorkspace({
  initial, info, libraries, files, aiStatus, canEdit, canReview, canDesignGuard, userId, startTab,
}: {
  initial: EstimateDetail; info: EstMetaInfo; libraries: RateLibrary[]; files: DgFile[]; aiStatus: EstAiStatus | null;
  canEdit: boolean; canReview: boolean; canDesignGuard: boolean; userId: string; startTab?: string;
}) {
  const [est, setEst] = useState(initial);
  const [tab, setTab] = useState<TabKey>(startTab === "suggestions" ? "suggestions" : "measures");
  const { call, busy, error, setError } = useEstCall();
  const base = `estimates/${est.id}`;

  useEffect(() => setError(null), [tab, setError]);

  const act = useCallback(
    async <T,>(path: string, body?: unknown, tag = path, method = "POST") =>
      call<T>(path.startsWith("/api/") ? path : `${base}${path ? `/${path}` : ""}`, body, method, tag),
    [call, base],
  );
  const update = useCallback(
    async (changes: Record<string, unknown>, tag: string) => {
      const out = await call<EstimateDetail>(base, { expected_version: est.version, ...changes }, "PUT", tag);
      if (out) setEst(out);
      return !!out;
    },
    [call, base, est.version],
  );
  const refresh = useCallback(async () => {
    const res = await fetch(`/api/estimating/${base}`).catch(() => null);
    if (res?.ok) setEst((await res.json()) as EstimateDetail);
  }, [base]);

  const ctx: EstCtx = { est, info, canEdit, canReview, busy, setEst, update, act, refresh };
  const r = est.result;
  const open = est.candidates.filter((c) => c.status === "OPEN").length;
  const unverified = Object.values(est.doc.inputs).filter((i) => !i.verified).length;
  const tone = est.status === "APPROVED" ? "PASS" : est.blocking ? "REVIEW" : "neutral";

  return (
    <Box sx={{ display: "grid", gap: 3, minWidth: 0 }}>
      <Box component="section" aria-label="Totals" sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))" }}>
        <KpiTile label="Direct cost" value={money(r.direct)} hint={`${r.rows.length} BOQ lines`} />
        <KpiTile label="Total incl. tax" value={money(r.total)} hint={r.total === null ? "Set margin and tax on Details" : `Sell ex tax ${money(r.sell)}`} />
        {r.delta !== null && <KpiTile label="Change from master" value={moneyDelta(r.delta)} hint={`Master direct ${money(r.baseCost)}`} />}
        <KpiTile label="State" value={est.status === "APPROVED" ? "Approved" : `${est.blocking} open`} hint={stateText(est)} tone={tone} />
      </Box>

      <Box sx={{ minWidth: 0 }}>
        <TabBar<TabKey>
          label="Estimate sections" value={tab} onChange={setTab}
          tabs={[
            { key: "details", label: "Details" },
            { key: "measures", label: "Measurements", badge: <Count n={unverified} /> },
            { key: "rates", label: "Rates" },
            { key: "boq", label: "Bill of quantities" },
            { key: "variations", label: "Variations" },
            { key: "suggestions", label: "Suggestions", badge: <Count n={open} tone="var(--link)" /> },
            { key: "approve", label: "Check & approve", badge: <Count n={est.blocking} tone="var(--fail)" /> },
          ]}
        />
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
        <Box role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} sx={{ minWidth: 0 }}>
          {tab === "details" && <DetailsTab ctx={ctx} />}
          {tab === "measures" && <MeasurementsTab ctx={ctx} />}
          {tab === "rates" && <RatesTab ctx={ctx} libraries={libraries} />}
          {tab === "boq" && <BoqTab ctx={ctx} />}
          {tab === "variations" && <VariationsTab ctx={ctx} />}
          {tab === "suggestions" && <SuggestionsTab ctx={ctx} files={files} aiStatus={aiStatus} canDesignGuard={canDesignGuard} />}
          {tab === "approve" && <ApproveTab ctx={ctx} userId={userId} />}
        </Box>
      </Box>
    </Box>
  );
}
