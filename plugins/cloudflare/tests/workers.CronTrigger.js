// A case of "thermite plugin test" for cloudflare.workers.CronTrigger: a Worker that runs every half hour. Its update
// adds a second schedule. Deleting the resource puts the Worker's schedules back to what they were: none.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const script = cloudflare.workers.Script("script", { content: "export default { fetch() { return new Response(\"ok\") }, scheduled() {} }", main: "index.js", compatibilityDate: "2026-11-01" })

cloudflare.workers.CronTrigger("case", { scriptName: script.name, schedules: [{ cron: "*/30 * * * *" }] })
