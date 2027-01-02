// Test-owned process only. Redirect exactly the synthetic HTTPS provider origin to the owned loopback server.
import "./qa-outbound.mjs";
const base = globalThis.fetch;
const loopback = new URL(process.env.FK_PLANNER_PROVIDER_TARGET || "");
if (loopback.protocol !== "http:" || loopback.hostname !== "127.0.0.1")
  throw Error("Planner QA requires an owned loopback transport");
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.href === "https://qa-only.fpl-provider.invalid/v1/published-picks")
    return base(new URL("/v1/published-picks", loopback), init);
  return base(input, init);
};
