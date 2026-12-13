// Mux the walkthrough: the screen recording plus each narration WAV at its timeline offset, light loudness
// normalisation, no music. Out: recordings/DesignGuard-walkthrough.mp4 (H.264 yuv420p CRF 20, AAC 192k, 1080p30).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ffmpegBin } from "./ffmpeg.mjs";

const REC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../recordings");
const VIDEO = path.join(REC, "walkthrough.webm");
const OUT = path.join(REC, "DesignGuard-walkthrough.mp4");
for (const f of [VIDEO, path.join(REC, "timeline.json")]) {
  if (!fs.existsSync(f)) throw new Error(`Missing ${path.relative(process.cwd(), f)}: run the recording first.`);
}
const { trimMs = 0, segments } = JSON.parse(fs.readFileSync(path.join(REC, "timeline.json"), "utf8"));
const clips = segments.filter((s) => fs.existsSync(path.join(REC, "audio", `${s.id}.wav`)));
if (clips.length === 0) throw new Error("No narration WAVs in recordings/audio: run scripts/walkthrough/tts.mjs first.");

const inputs = ["-ss", (trimMs / 1000).toFixed(3), "-i", VIDEO];
const chains = [];
clips.forEach((s, i) => {
  inputs.push("-i", path.join(REC, "audio", `${s.id}.wav`));
  const delay = Math.max(0, Math.round(s.startMs - trimMs));
  chains.push(`[${i + 1}:a]adelay=delays=${delay}:all=1[a${i}]`);
});
const mix = `${clips.map((_, i) => `[a${i}]`).join("")}amix=inputs=${clips.length}:normalize=0:dropout_transition=0,`
  + "loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,apad[aout]";
const video = "[0:v]fps=30,scale=1920:1080:flags=lanczos,format=yuv420p[vout]";

execFileSync(ffmpegBin("ffmpeg"), [
  "-v", "error", "-stats", "-y", ...inputs,
  "-filter_complex", [...chains, mix, video].join(";"),
  "-map", "[vout]", "-map", "[aout]", "-shortest",
  "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30",
  "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
  "-movflags", "+faststart", OUT,
], { stdio: "inherit" });

const probe = execFileSync(ffmpegBin("ffprobe"), ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", OUT], { encoding: "utf8" });
const info = JSON.parse(probe);
console.log(`${path.relative(process.cwd(), OUT)}: ${Number(info.format.duration).toFixed(1)} s, ${info.streams.map((s) => s.codec_type === "video" ? `${s.codec_name} ${s.width}x${s.height}` : s.codec_name).join(" + ")}`);
