// The update of the case workers.CronTrigger: a second schedule, at five past every hour.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const script = cloudflare.workers.Script("script", { content: "export default { fetch() { return new Response(\"ok\") }, scheduled() {} }", main: "index.js", compatibilityDate: "2026-11-01" })

cloudflare.workers.CronTrigger("case", { scriptName: script.name, schedules: [{ cron: "*/30 * * * *" }, { cron: "5 * * * *" }] })
