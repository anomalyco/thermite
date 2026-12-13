// A database, a function bound to it and a bucket. Then the state is lost.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const password = aws.secrets.getSecret({ id: "shop/db" }).fields["password"]
const db = aws.rds.Instance(
  "main",
  { engine: "postgres", instanceClass: "db.t4g.xlarge", masterUsername: "app", masterUserPassword: password },
  { protect: true, adopt: "%db%" },
)
const role = aws.iam.Role("api", { service: "lambda.amazonaws.com" }, { adopt: "%role%" })
aws.lambda.Function(
  "api",
  { code: thermite.asset("./fn"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { DATABASE_HOST: db.endpoint, DATABASE_PASSWORD: password } },
  { adopt: "%fn%" },
)
aws.s3.Bucket("uploads", { versioning: true }, { adopt: "%bucket%" })

return { endpoint: db.endpoint }
