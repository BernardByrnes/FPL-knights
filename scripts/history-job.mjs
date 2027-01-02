/** Defense in depth; the workflow also evaluates these conditions before dispatch. */
export function allowsPrivateHistoryJob(env) {
  return env.FK_HISTORY_ENABLED==="1" &&
    (env.GITHUB_EVENT_NAME==="schedule" || env.GITHUB_EVENT_NAME==="workflow_dispatch") &&
    env.GITHUB_REF_PROTECTED==="true" &&
    Boolean(env.FK_HISTORY_DEFAULT_BRANCH) &&
    env.GITHUB_REF==="refs/heads/"+env.FK_HISTORY_DEFAULT_BRANCH;
}

try {
  if(!allowsPrivateHistoryJob(process.env)) {
    console.log(JSON.stringify({status:"disabled"}));
  } else {
    const {runHistory}=await import("./history.mjs");
    console.log(JSON.stringify({mode:"capture",...await runHistory("capture")}));
  }
} catch {
  console.error(JSON.stringify({status:"failed"}));
  process.exitCode=1;
}
