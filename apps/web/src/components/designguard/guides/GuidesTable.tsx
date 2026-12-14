import Box from "@mui/material/Box";
import NextLink from "next/link";
import AppButton from "@/components/ui/AppButton";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import { srOnly } from "@/components/ui/srOnly";
import { guideStatus } from "@/lib/dgGuides";
import type { DgGuideSummary } from "@/lib/dgTypes";
import { Tag, type TagTone } from "../StatusTag";

const tone = (g: DgGuideSummary): TagTone =>
  !g.readable ? "fail" : g.published_on ? "pass" : g.decided > 0 ? "review" : "neutral";

const num = { textAlign: "right !important" } as const;
const right = { textAlign: "right" } as const;

export default function GuidesTable({ guides }: { guides: DgGuideSummary[] }) {
  return (
    <SectionCard title="Guides">
      {guides.length === 0 ? (
        <EmptyState
          icon="folder"
          title="No guides yet"
          body="Upload a council or estate compliance guide (PDF) to start. DesignGuard reads its rows and checks them against the R-Codes."
        />
      ) : (
        <TableScroll minWidth={880} label="Guides">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr>
                <th>Guide</th>
                <th style={right}>Rows</th>
                <th style={right}>Matches</th>
                <th style={right}>Differs</th>
                <th style={right}>Source needed</th>
                <th style={right}>Judgement</th>
                <th style={right}>Decided</th>
                <th>Status</th>
                <Box component="th" sx={{ position: "relative", overflow: "hidden" }}><Box component="span" sx={srOnly}>Open</Box></Box>
              </tr>
            </thead>
            <tbody>
              {guides.map((g) => (
                <tr key={g.id}>
                  <td>
                    <Box sx={{ fontWeight: 700, color: "var(--heading)" }}>{g.name}</Box>
                    <Box sx={{ fontSize: 12.5, color: "var(--muted)" }}>
                      {g.authority_slug} · {g.state} · edition {g.edition} · updated {g.updated_on.slice(0, 10)}
                    </Box>
                  </td>
                  <Box component="td" sx={num}>{g.rows}</Box>
                  <Box component="td" sx={num}>{g.counts.match}</Box>
                  <Box component="td" sx={num}>{g.counts.mismatch}</Box>
                  <Box component="td" sx={num}>{g.counts.source_needed}</Box>
                  <Box component="td" sx={num}>{g.counts.needs_judgement + g.counts.not_in_reference}</Box>
                  <Box component="td" sx={num}>{g.decided}/{g.cells}</Box>
                  <td><Tag tone={tone(g)}>{guideStatus(g)}</Tag></td>
                  <td>
                    <AppButton size="small" component={NextLink} href={`/designguard/guides/${encodeURIComponent(g.id)}`} aria-label={`Open ${g.name}`}>
                      Open
                    </AppButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      )}
    </SectionCard>
  );
}
