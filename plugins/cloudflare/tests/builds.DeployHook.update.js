// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.builds.DeployHook, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const scriptName = cloudflare.workers.Script("parent-script", { content: "export default { fetch() { return new Response(\"ok\") } }", main: "index.js", compatibilityDate: "2026-11-01" })

const made = cloudflare.builds.DeployHook("case", {
  "scriptName": scriptName.name,
  "branch": "main-updated",
  "deployHookName": "thermite-test-deployhookname"
})

return { id: made.id }
