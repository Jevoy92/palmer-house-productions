import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const fonts: Record<string, string> = {
  "Poppins-Bold.ttf": "983676516167748b74de6f4771fb384c664fd913acb8b471122ecacf5da5ea6c",
  "Poppins-Medium.ttf": "90373e7d838d32468438fc3e152dca0bdb12edcab99ea639f158790b1ba1fd05",
  "Anton-Regular.ttf": "a4ba3a92350ebb031da0cb47630ac49eb265082ca1bc0450442f4a83ab947cab",
  "DMSerifDisplay-Regular.ttf": "8cc3643535edf039aa5d95440a8542735e9197e4f4b8d9303e980fefbf5ab616",
  "Caveat-Bold.ttf": "29e5cf4177d79af56c256c24f687fd6a74c3d04c3c4660ccca87b0a6d1fa3452",
};
export function workerPreflight() {
  for (const [name, digest] of Object.entries(fonts)) {
    const bytes = readFileSync(new URL(`./assets/fonts/${name}`, import.meta.url));
    if (createHash("sha256").update(bytes).digest("hex") !== digest) throw new Error(`Font integrity failed: ${name}`);
  }
  for (const binary of ["ffmpeg", "ffprobe"])
    if (spawnSync(binary, ["-version"], { stdio: "ignore" }).status !== 0) throw new Error(`Missing ${binary}`);
  return { fonts: Object.keys(fonts).length, encoders: 2 };
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) console.log(JSON.stringify(workerPreflight()));