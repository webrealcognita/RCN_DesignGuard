import Box from "@mui/material/Box";
import EmptyState from "@/components/ui/EmptyState";
import SectionCard from "@/components/ui/SectionCard";
import TableScroll, { tableSx } from "@/components/ui/TableScroll";
import type { RulePack } from "@/lib/qgTypes";
import Chip from "./Chip";

function Approved({ p }: { p: RulePack }) {
  if (p.example) return <Chip>Example only, never used</Chip>;
  return p.approved ? <Chip color="var(--pass)">Approved</Chip> : <Chip color="var(--review)">Not approved</Chip>;
}

/** The installed rule pack files, read-only: a pack is changed by replacing its file, never from this page. */
export default function RulePacksCard({ packs }: { packs: RulePack[] | null }) {
  return (
    <SectionCard
      title="Rule packs (read-only)"
      subtitle="Installed client/region rule packs. A round uses only an approved pack for its exact client and region; without one, regional checks stay REVIEW."
    >
      {packs === null ? (
        <Box role="status" sx={{ fontSize: 13.5, color: "var(--muted)" }}>The rule packs could not be read just now.</Box>
      ) : packs.length === 0 ? (
        <EmptyState icon="folder" title="No rule packs installed" />
      ) : (
        <TableScroll minWidth={{ xs: 560, sm: 640 }} label="Rule packs">
          <Box component="table" sx={tableSx}>
            <thead>
              <tr><th>File</th><th>Client</th><th>Region</th><th>Version</th><th>Approved</th></tr>
            </thead>
            <tbody>
              {packs.map((p) => (
                <tr key={p.file}>
                  <td><Box component="code" sx={{ fontSize: 13, overflowWrap: "break-word" }}>{p.file}</Box></td>
                  <td>{p.client ?? "—"}</td>
                  <td>{p.region ?? "—"}</td>
                  <td>{p.version ?? "None"}</td>
                  <td><Approved p={p} /></td>
                </tr>
              ))}
            </tbody>
          </Box>
        </TableScroll>
      )}
    </SectionCard>
  );
}
