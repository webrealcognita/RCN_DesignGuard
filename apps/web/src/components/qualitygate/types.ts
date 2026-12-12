import type { RoundDetail } from "@/lib/qgTypes";
import type { useRoundAction } from "./useRoundAction";

/** What every workspace tab gets: the round, who is looking, and the action runner. */
export type PanelProps = {
  round: RoundDetail;
  perms: string[];
  userId: string;
  userName: string;
  act: ReturnType<typeof useRoundAction>;
};

export const has = (perms: string[], p: string) => perms.includes(p);
