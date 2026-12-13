const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const random = thermite.plugin("thermite:random", {})
const secretText = random.Password("text", { length: 32 }).result

const script = cloudflare.workers.Script("parent-script", { content: "export default { fetch() { return new Response(\"ok\") } }", main: "index.js", compatibilityDate: "2026-11-01" })

const made = cloudflare.workers.ScriptSecret("case", {
  scriptName: script.name,
  name: "thermite-test-secret",
  type: "secret_text",
  text: secretText
})

return { id: made.id }
