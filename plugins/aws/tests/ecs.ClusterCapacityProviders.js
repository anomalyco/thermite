// A case: a cluster that runs on Fargate, and on Fargate Spot when asked.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const cluster = aws.ecs.Cluster("providers", { tags })
aws.ecs.ClusterCapacityProviders("providers", { clusterName: cluster.name, capacityProviders: ["FARGATE", "FARGATE_SPOT"], defaultCapacityProviderStrategies: [{ capacityProvider: "FARGATE", weight: 1, base: 0 }] })

return {}
