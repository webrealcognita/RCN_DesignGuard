// Narration for a walkthrough video (`node tts.mjs designguard|qualitygate`): one WAV per segment of
// narration/<name>.json in recordings/<name>/audio/, plus durations.json (ffprobe).
// Voice: edge-tts (en-AU-NatashaNeural, fallback en-US-AriaNeural) when Python can import it, otherwise Windows
// System.Speech ("Microsoft Zira Desktop", rate 0) through tts-sapi.ps1. Installs nothing.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ffmpegBin } from "./ffmpeg.mjs";
import { video } from "./videos.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const V = video(process.argv[2]);
const OUT = V.audio;
const NARRATION = JSON.parse(fs.readFileSync(V.narration, "utf8"));
const EDGE_VOICES = ["en-AU-NatashaNeural", "en-US-AriaNeural"];
const SAPI_VOICE = "Microsoft Zira Desktop";

const ok = (cmd, args) => spawnSync(cmd, args, { stdio: "ignore", windowsHide: true }).status === 0;

/** 48 kHz stereo 16-bit WAV, so every segment mixes the same way. */
function toWav(src, dst) {
  execFileSync(ffmpegBin("ffmpeg"), ["-v", "error", "-y", "-i", src, "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", dst]);
}

function edge(voice, text, wav) {
  const mp3 = wav.replace(/\.wav$/, ".mp3");
  const r = spawnSync("python", ["-m", "edge_tts", "--voice", voice, "--text", text, "--write-media", mp3], { stdio: "pipe", windowsHide: true });
  if (r.status !== 0 || !fs.existsSync(mp3)) return false;
  toWav(mp3, wav);
  fs.rmSync(mp3);
  return true;
}

function sapi(text, wav) {
  const raw = wav.replace(/\.wav$/, ".sapi.wav");
  execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-File", path.join(HERE, "tts-sapi.ps1"), "-Text", text, "-Out", raw, "-Voice", SAPI_VOICE], { stdio: "pipe", windowsHide: true });
  toWav(raw, wav);
  fs.rmSync(raw);
}

function duration(file) {
  const out = execFileSync(ffmpegBin("ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  return Math.round(parseFloat(out.trim()) * 1000);
}

fs.mkdirSync(OUT, { recursive: true });
let voice = null;
if (ok("python", ["-c", "import edge_tts"])) {
  const probe = path.join(OUT, "_probe.wav");
  voice = EDGE_VOICES.find((v) => edge(v, "Test.", probe)) ?? null;
  fs.rmSync(probe, { force: true });
}
const engine = voice ? "edge-tts" : "System.Speech";
voice ??= SAPI_VOICE;
console.log(`TTS: ${engine}, voice ${voice}`);

const segments = {};
for (const { id, text } of NARRATION) {
  const wav = path.join(OUT, `${id}.wav`);
  if (engine === "edge-tts") {
    if (!edge(voice, text, wav)) throw new Error(`edge-tts failed for segment ${id}`);
  } else sapi(text, wav);
  segments[id] = duration(wav);
  console.log(`  ${id.padEnd(15)} ${(segments[id] / 1000).toFixed(1)} s`);
}
fs.writeFileSync(path.join(OUT, "durations.json"), JSON.stringify({ engine, voice, segments }, null, 2));
const total = Object.values(segments).reduce((a, b) => a + b, 0);
console.log(`Narration total ${(total / 1000).toFixed(1)} s -> ${path.relative(process.cwd(), path.join(OUT, "durations.json"))}`);
