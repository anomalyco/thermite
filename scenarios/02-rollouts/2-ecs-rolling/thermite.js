// An ECS rolling update that the platform guards: circuit breaker, alarm rollback, bake.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const image = aws.build.Build("api", {
  cwd: "./svc",
  command: ["docker", "buildx", "build", "--push", "."],
  inputs: [thermite.asset("./svc").hash],
  output: "image",
})
const cluster = aws.ecs.Cluster("main", {})
const task = aws.ecs.TaskDefinition("api", { family: "api", image: image.digest, port: 8080 })
const alarm = aws.cloudwatch.Alarm("svc-5xx", { namespace: "AWS/ELB", metric: "HTTPCode_Target_5XX_Count", threshold: 3, period: 60, evaluationPeriods: 2 })

// The rollout is resource props, and the platform executes it. The plugin's waiter holds the call until the
// deployment is terminal and turns a rollback into a typed error.
const service = aws.ecs.Service(
  "api",
  {
    cluster: cluster.name,
    taskDefinition: task.arnWithRevision,
    desiredCount: 3,
    deployment: {
      maximumPercent: 200,
      minimumHealthyPercent: 100,
      circuitBreaker: { enable: true, rollback: true },
      alarms: { names: [alarm.name], enable: true, rollback: true },
      bakeMinutes: 10,
    },
  },
  { retry: { attempts: 2 } },
)

return { service: service.name, taskSet: service.primaryTaskSet }
