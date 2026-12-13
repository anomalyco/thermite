// A case: a command document and a maintenance window.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.ssm.Document("hello", {
  documentType: "Command",
  documentFormat: "JSON",
  content: JSON.stringify({ schemaVersion: "2.2", description: "says hello", mainSteps: [{ action: "aws:runShellScript", name: "hello", inputs: { runCommand: ["echo hello"] } }] }),
  tags: { "thermite:test": "true" },
})
aws.ssm.MaintenanceWindow("nightly", { schedule: "cron(0 3 ? * SUN *)", duration: 3, cutoff: 1, tags: { "thermite:test": "true" } })
aws.ssm.PatchBaseline("linux", { operatingSystem: "AMAZON_LINUX_2023", approvedPatches: ["kernel"], description: "the patches", tags: { "thermite:test": "true" } })

return {}
