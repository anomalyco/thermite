// Build an image, push it, deploy it to Fargate pinned by digest, and smoke-test it: one apply.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const repo = aws.ecr.Repository("app", { immutableTags: true })
// Builds run in apply, never in plan (D6). The plan shows the build; its outputs are known after apply.
const build = aws.build.Build("api", {
  cwd: "./api",
  command: ["docker", "buildx", "build", "."],
  inputs: [thermite.asset("./api").hash],
  env: { API_URL: "https://api.anoma.ly", SOURCE_DATE_EPOCH: "0" },
  output: "image.tar",
})
const image = aws.ecr.Image("api", { repository: repo.name, from: build.output })

const role = aws.iam.Role("execution", { service: "ecs-tasks.amazonaws.com" })
const task = aws.ecs.TaskDefinition("api", {
  family: "api",
  image: `${repo.uri}@${image.digest}`, // by digest, never by tag
  port: 8080,
  executionRole: role.arn,
  environment: { DB_PASSWORD: aws.secrets.getSecret({ id: "app/db" }).fields["password"] },
})
const cluster = aws.ecs.Cluster("main", {})
const service = aws.ecs.Service("api", {
  cluster: cluster.name,
  taskDefinition: task.arnWithRevision,
  desiredCount: 3,
  deployment: { maximumPercent: 200, minimumHealthyPercent: 100, wait: "stable" },
})

aws.http.Request(
  "smoke",
  { method: "GET", url: "https://api.anoma.ly/healthz", expect: { status: 200 }, triggers: [task.revision] },
  { dependsOn: [service], retry: { attempts: 30 } },
)

return { image: image.digest, service: service.name }
