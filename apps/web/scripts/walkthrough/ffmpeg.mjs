// ffmpeg / ffprobe from PATH, else the winget Gyan.FFmpeg.Essentials install.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WINGET = path.join(
  os.homedir(),
  "AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg.Essentials_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.1-essentials_build/bin",
);

export function ffmpegBin(name) {
  if (spawnSync(name, ["-version"], { stdio: "ignore", windowsHide: true }).status === 0) return name;
  const exe = path.join(WINGET, `${name}.exe`);
  if (fs.existsSync(exe)) return exe;
  throw new Error(`${name} not found on PATH or in ${WINGET}`);
}
