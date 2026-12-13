// A case: an ECS cluster with nothing in it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const cluster = aws.ecs.Cluster("jobs", { settings: [{ name: "containerInsights", value: "disabled" }], tags: { "thermite:test": "true", team: "one" } })

return { cluster: cluster.arn }
