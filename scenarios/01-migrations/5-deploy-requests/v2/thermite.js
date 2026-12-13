// A schema change through a PlanetScale deploy request. The cutover is a deploy of its own.
const ps = thermite.plugin("./plugins/fake", { account: "planetscale-anomaly", region: "global" })
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = ps.planetscale.Database("app", { databaseName: "app", safeMigrations: true }, { protect: true })
const dev = ps.planetscale.Branch("expander", { database: db.name, base: "main" })
// The plugin's waiter holds this call until the request is ready to deploy.
const request = ps.planetscale.DeployRequest("split-name", { database: db.name, from: dev.name, notes: "split accounts.full_name" })

// Deploy N+1: creating this resource is "apply the changes". Deleting it inside the window is the revert.
ps.planetscale.Cutover("split-name", { deployRequest: request.id })

const role = aws.iam.Role("handler", { service: "lambda.amazonaws.com" })
aws.lambda.Function("handler", {
  code: thermite.asset("./src"),
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: role.arn,
  environment: { DATABASE: db.name },
})

return { request: request.id, state: request.state, revertableUntil: request.revertableUntil }
