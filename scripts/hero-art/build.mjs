/**
 * Renders the landing page's 3D objects to public/3d/*.webp. Run it after
 * changing app/components/three/objects.ts:
 *
 *   node scripts/hero-art/build.mjs
 *
 * Needs Google Chrome; set CHROME if it isn't on the PATH as google-chrome.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const SIZE = 440;
const PORT = 9399;
const root = join(import.meta.dirname, "../..");
const out = join(root, "public/3d");

const bundle = await build({
  entryPoints: [join(import.meta.dirname, "still.ts")],
  bundle: true,
  format: "iife",
  write: false,
});

const profile = mkdtempSync(join(tmpdir(), "hero-art-"));
const chrome = spawn(
  process.env.CHROME ?? "google-chrome",
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "about:blank"],
  { stdio: "ignore" },
);
const exited = new Promise((resolve) => chrome.once("exit", resolve));

try {
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json(), () => []);
    page = targets.find((t) => t.type === "page");
  }
  if (!page) throw new Error("Chrome did not start");

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => (socket.onopen = resolve));
  const evaluate = (expression) =>
    new Promise((resolve, reject) => {
      socket.onmessage = ({ data }) => {
        const { id, result } = JSON.parse(data);
        if (id !== 1) return; // an event, not our answer
        if (result.exceptionDetails) reject(new Error(result.exceptionDetails.exception?.description));
        else resolve(result.result.value);
      };
      socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
    });

  await evaluate(bundle.outputFiles[0].text);
  const stills = await evaluate(`renderStills(${SIZE})`);
  mkdirSync(out, { recursive: true });
  for (const [name, url] of Object.entries(stills)) {
    const file = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(join(out, `${name}.webp`), file);
    console.log(`public/3d/${name}.webp ${(file.length / 1024).toFixed(1)} KB`);
  }
} finally {
  chrome.kill();
  await exited;
  rmSync(profile, { recursive: true, force: true });
}
