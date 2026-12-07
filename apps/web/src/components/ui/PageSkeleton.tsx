import Box from "@mui/material/Box";
import Skeleton from "@mui/material/Skeleton";
import { CARD_PAD, cardSx } from "./SectionCard";

const bone = { bgcolor: "var(--row)", borderRadius: "8px", transform: "none" } as const;

function Card({ lines = 3, facts = false, height }: { lines?: number; facts?: boolean; height?: number }) {
  return (
    <Box sx={{ ...cardSx, p: CARD_PAD }}>
      {height ? (
        <Skeleton variant="rounded" height={height} sx={bone} />
      ) : (
        <>
          {!facts && <Skeleton width={200} height={24} sx={{ ...bone, mb: 2.5 }} />}
          {facts ? (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))", gap: 3 }}>
              {Array.from({ length: 5 }, (_, i) => (
                <Box key={i} sx={{ display: "grid", gap: 0.75 }}>
                  <Skeleton width="45%" height={14} sx={bone} />
                  <Skeleton width="80%" height={20} sx={bone} />
                </Box>
              ))}
            </Box>
          ) : (
            <Box sx={{ display: "grid", gap: 1.5 }}>
              {Array.from({ length: lines }, (_, i) => (
                <Skeleton key={i} height={18} width={i === lines - 1 ? "60%" : "100%"} sx={bone} />
              ))}
            </Box>
          )}
        </>
      )}
    </Box>
  );
}

/** Loading placeholder in the page's own layout: header, then cards. `stepper` adds the assessment step bar. */
export default function PageSkeleton({ facts = true, stepper = false, cards = 1 }: { facts?: boolean; stepper?: boolean; cards?: number }) {
  return (
    <Box aria-busy="true" aria-label="Loading" role="status">
      <Box sx={{ mb: 3, display: "grid", gap: 1 }}>
        <Skeleton width={110} height={16} sx={bone} />
        <Skeleton width="min(420px, 80%)" height={34} sx={bone} />
        <Skeleton width="min(320px, 60%)" height={18} sx={bone} />
      </Box>
      <Box sx={{ display: "grid", gap: 3 }}>
        {facts && <Card facts />}
        {stepper && <Card height={48} />}
        {Array.from({ length: cards }, (_, i) => (
          <Card key={i} lines={4} />
        ))}
      </Box>
    </Box>
  );
}
