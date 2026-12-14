// The narrated walkthrough videos and where each one's files live. Narration: narration/<name>.json. Working files
// (audio/, walkthrough.webm, timeline.json, shots/) in recordings/<name>/; the finished MP4 in recordings/.
// e2e/walkthrough/common.ts uses the same layout.
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REC = path.resolve(HERE, "../../recordings");
const MP4 = { designguard: "DesignGuard-walkthrough.mp4", qualitygate: "QualityGate-walkthrough.mp4" };

/** Paths for one video; the name comes from the command line (`node tts.mjs qualitygate`). */
export function video(name) {
  if (!Object.hasOwn(MP4, name)) throw new Error(`Name the video: one of ${Object.keys(MP4).join(", ")} (got "${name ?? ""}").`);
  const dir = path.join(REC, name);
  return {
    name,
    narration: path.join(HERE, "narration", `${name}.json`),
    dir,
    audio: path.join(dir, "audio"),
    webm: path.join(dir, "walkthrough.webm"),
    timeline: path.join(dir, "timeline.json"),
    mp4: path.join(REC, MP4[name]),
  };
}
