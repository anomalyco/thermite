// A case: a patch baseline's patch group, and a maintenance window's target of the instances of a tag, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const baseline = aws.ssm.PatchBaseline("group", { approvedPatches: ["KB123456"], tags })
aws.ssm.PatchGroup("group", { baselineId: baseline.id, patchGroup: "thermite-test-group" })
const window = aws.ssm.MaintenanceWindow("targets", { schedule: "cron(0 16 ? * TUE *)", duration: 1, cutoff: 0, tags })
aws.ssm.MaintenanceWindowTarget("tagged", { windowId: window.id, resourceType: "INSTANCE", targets: [{ key: "tag:thermite-test", values: ["true"] }] })

return {}
