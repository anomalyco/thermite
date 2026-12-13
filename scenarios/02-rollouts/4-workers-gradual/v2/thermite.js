// Cloudflare Workers gradual deployments: upload a version, then shift traffic in steps. Each step is a deploy.
const cloudflare = thermite.plugin("./plugins/fake", {
  account: "cf-anomaly",
  region: "global",
  token: thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" }).secrets.getSecret({ id: "cloudflare/api" }).fields["token"],
})

const bundle = cloudflare.build.Build("site", { cwd: "./worker", command: ["npm", "run", "build"], inputs: [thermite.asset("./worker").hash], output: "dist" })
const script = cloudflare.workers.Script("api", { scriptName: "anoma-api", code: bundle.output })

// The versions that exist before this deploy. A read: plain data, so indexing and .length are fine.
const versions = cloudflare.workers.findVersions({ scriptName: "anoma-api" })
const previous = versions[versions.length - 1]
const next = script.latestVersionId

cloudflare.workers.Deployment("live", {
  scriptName: script.name,
  versions: [{ id: next, percentage: 25 }, { id: previous.id, percentage: 75 }],
})

return { deployed: next, previous: previous.id }
