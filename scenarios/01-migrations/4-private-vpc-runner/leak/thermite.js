// Migrations against a private database, run by an in-VPC task whose image is built in the same apply.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { url: aws.secrets.getSecret({ id: "app/db-url" }).fields["url"] } })
const group = aws.ec2.SecurityGroup("db", { vpcId: vpc.id, description: "postgres, from the migrator only" })
const db = aws.rds.Cluster("pg", {
  engine: "aurora-postgresql",
  masterUsername: "app",
  manageMasterUserPassword: true,
  securityGroupIds: [group.id],
  publiclyAccessible: false,
})

// A handle from a secret read. The value never enters the program, the plan or state.
const dbUrl = aws.secrets.getSecret({ id: "app/db-url" }).fields["url"]

const migrations = thermite.asset("./migrations")
const image = aws.build.Build("migrator-img", {
  command: ["docker", "build", "-f", "Dockerfile.migrator", "."],
  inputs: [migrations.hash, thermite.asset("./Dockerfile.migrator").hash],
  output: "image",
})
const jobs = aws.ecs.Cluster("jobs", {})
const migrate = aws.ecs.RunTask(
  "migrate",
  {
    cluster: jobs.name,
    image: image.output, // known after the build: it flows in as data and orders the task after the build
    command: ["migrate", "deploy"],
    env: { DATABASE_URL: dbUrl },
    network: { securityGroup: group.id },
    triggers: [migrations.hash],
  },
  { dependsOn: [db] },
)

const role = aws.iam.Role("service", { service: "lambda.amazonaws.com" })
aws.lambda.Function(
  "service",
  { code: thermite.asset("./src"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { DATABASE_URL: dbUrl } },
  { dependsOn: [migrate] },
)

return { exitCode: migrate.exitCode, logs: migrate.logsUrl }
