import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

// Temporary theme preview; replaced by the real shell in a later task.
const outcomes = [
  { label: "PASS", color: "success" },
  { label: "FAIL", color: "error" },
  { label: "REVIEW", color: "secondary" },
  { label: "VERIFY", color: "warning" },
] as const;

export default function Preview() {
  return (
    <main style={{ padding: 32 }}>
      <Typography variant="h4" component="h1" gutterBottom>
        RCN Platform
      </Typography>
      <Stack direction="row" spacing={1} alignItems="center">
        <Button variant="contained">Primary action</Button>
        {outcomes.map((o) => (
          <Chip key={o.label} label={o.label} color={o.color} variant="outlined" />
        ))}
      </Stack>
    </main>
  );
}
