import Box from "@mui/material/Box";

/** Thin progress bar with an accessible value ("3 of 5 changes done"). */
export default function ProgressBar({ done, total, label = "changes done" }: { done: number; total: number; label?: string }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <Box
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-label={`${done} of ${total} ${label}`}
      sx={{ height: 6, borderRadius: 999, bgcolor: "var(--chip)", overflow: "hidden" }}
    >
      <Box
        sx={{
          height: "100%", width: `${pct}%`, borderRadius: 999,
          background: pct === 100 ? "var(--pass)" : "linear-gradient(90deg, var(--teal), #2DD67F)",
          transition: "width .4s var(--ease)",
        }}
      />
    </Box>
  );
}
