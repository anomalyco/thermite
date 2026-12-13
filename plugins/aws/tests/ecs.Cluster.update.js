const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const cluster = aws.ecs.Cluster("jobs", { settings: [{ name: "containerInsights", value: "disabled" }], tags: { "thermite:test": "true", team: "two" } })

return { cluster: cluster.arn }
