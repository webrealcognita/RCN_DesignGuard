import Box from "@mui/material/Box";
import Link from "next/link";
import type { KnowledgeRef } from "@/lib/qgTypes";

/** The reviewed knowledge entries (as they were) that reached the AI for a note or an opinion. */
export default function KnowledgeRefs({ refs, label = "Reviewed knowledge sent as reference" }: { refs: KnowledgeRef[] | null; label?: string }) {
  if (!refs || refs.length === 0) return null;
  return (
    <Box sx={{ fontSize: 12, color: "var(--muted)", overflowWrap: "anywhere" }}>
      {label}:{" "}
      {refs.map((r, i) => (
        <span key={`${r.id}-${r.version}`}>
          {i > 0 && "; "}
          <Box component={Link} href={`/quality-gate/knowledge/${r.id}`} sx={{ color: "var(--link)", fontWeight: 600 }}>{r.title}</Box>
          {` (version ${r.version})`}
        </span>
      ))}
    </Box>
  );
}
