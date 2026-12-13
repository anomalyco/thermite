// A case of "thermite plugin test" for cloudflare.workflows.Workflow.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const code = "import { WorkflowEntrypoint } from \"cloudflare:workers\"\nexport class ThermiteTestFlow extends WorkflowEntrypoint {\n  async run(event, step) {\n    return await step.do(\"noop\", async () => \"ok\")\n  }\n}\nexport default { fetch() { return new Response(\"ok\") } }\n"

const script = cloudflare.workers.Script("thermite-test-workflow-script", { content: code, main: "index.js", compatibilityDate: "2026-11-01" })

const made = cloudflare.workflows.Workflow("case", {
  "workflowName": "thermite-test-workflow",
  "className": "ThermiteTestFlow",
  "scriptName": script.name,
  "defaultRetention": { "errorRetention": "1 day" }
})

return { id: made.id }
