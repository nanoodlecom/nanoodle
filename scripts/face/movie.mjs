import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

// Clocked JPEG frames and a voice recording on the same timeline.
export async function movie({ frame, frames, lead, fps, wav, video }) {
  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-threads",
      "2",
      "-framerate",
      String(fps),
      "-f",
      "image2pipe",
      "-vcodec",
      "mjpeg",
      "-i",
      "-",
      "-i",
      wav,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-af",
      "adelay=" + Math.round(1000 * lead) + ":all=1,apad",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-threads",
      "3",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "15",
      "-c:a",
      "aac",
      "-b:a",
      "112k",
      "-ar",
      "48000",
      "-t",
      String(frames / fps),
      "-movflags",
      "+faststart",
      video,
    ],
    { stdio: ["pipe", "ignore", "inherit"] },
  );
  const done = once(ffmpeg, "close");
  try {
    for (let i = 0; i < frames; i++) {
      if (!ffmpeg.stdin.write(await frame(i))) await once(ffmpeg.stdin, "drain");
      if (i % 60 === 0) console.log(video, i, frames);
    }
  } finally {
    ffmpeg.stdin.end();
  }
  assert.equal((await done)[0], 0);
}
