/** Stage exact locally-installed assets: no CDN, private inputs or network calls. */
import { createRequire } from "node:module";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { buildNativePlannerModules } from "./build-native-planner.mjs";
const require = createRequire(import.meta.url);
const build = dirname(require.resolve("highs/runtime"));
const pkg = resolve(build, "..");
const {version} = JSON.parse(await readFile(resolve(pkg,"package.json"),"utf8"));
if (version !== "1.16.0") throw Error("Unexpected HiGHS version; verify asset paths and worker together.");
const dst = resolve(dirname(fileURLToPath(import.meta.url)), "../public/vendor/highs-1.16.0");
await mkdir(dst, {recursive:true});
for (const [source,name] of [[resolve(build,"highs.mjs"),"highs.mjs"],[resolve(build,"highs.wasm"),"highs.wasm"],[resolve(pkg,"LICENSE"),"LICENSE"]]) {
  const bytes=await readFile(source);
  if (!bytes.length || (name.endsWith(".wasm") && !bytes.subarray(0,4).equals(Buffer.from([0,97,115,109])))) throw Error("Invalid installed asset: "+name);
  const out=resolve(dst,name); await writeFile(out,bytes);
  if (!(await readFile(out)).equals(bytes)) throw Error("Staged asset failed verification: "+name);
  console.log("Verified local HiGHS",version,name,bytes.length,createHash("sha256").update(bytes).digest("hex"));
}

for (const [name,bytes] of await buildNativePlannerModules()) {
  const out=resolve(dst,name);
  await mkdir(dirname(out),{recursive:true});
  await writeFile(out,bytes);
  if (!(await readFile(out)).equals(bytes)) throw Error("Staged native planner asset failed verification: " + name);
  console.log("Verified native planner",name,bytes.length,createHash("sha256").update(bytes).digest("hex"));
}
