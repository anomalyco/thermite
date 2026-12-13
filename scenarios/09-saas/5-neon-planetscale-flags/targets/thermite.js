// A data tier: a Neon project with a branch per open pull request, a PlanetScale deploy request, feature flags.
const github = thermite.plugin("./plugins/fake", { account: "gh-anomalyco", region: "global" })
const neon = thermite.plugin("./plugins/fake", { account: "neon-anomaly", region: "aws-us-east-1" })
const planetscale = thermite.plugin("./plugins/fake", { account: "planetscale-anomaly", region: "global" })
const launchdarkly = thermite.plugin("./plugins/fake", { account: "ld-anomaly", region: "global" })
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const data = thermite.component("neon", () => {
  const project = neon.neon.Project("shop", { projectName: "shop" })
  // Neon makes the default branch with the project. Adopt takes it over instead of creating a second one; its ID
  // is an output of the project, so the adoption happens once the project exists.
  const main = neon.neon.Branch("main", { projectId: project.id, branchName: "main" }, { adopt: project.defaultBranchId })
  neon.neon.Database("app", { branchId: main.id, databaseName: "app" })
  const role = neon.neon.Role("app", { branchId: main.id, roleName: "app" })
  const endpoint = neon.neon.Endpoint("rw", { branchId: main.id, mode: "read_write" })

  const env = { PGHOST: endpoint.host, PGUSER: "app", PGPASSWORD: role.password }
  const migrate = aws.command.Command("migrate", { run: ["bunx", "drizzle-kit", "migrate"], env, triggers: [thermite.asset("./db/migrations").hash] }, { retry: { attempts: 3 } })
  aws.command.Command("seed", { run: ["psql", "-f", "db/seed.sql"], env, triggers: [thermite.asset("./db/seed.sql").hash] }, { dependsOn: [migrate] })

  // One branch per open pull request. The list is a read, so its length is known and the IDs come from it.
  for (const pull of github.github.findOpenPullRequests({ repo: "anomalyco/shop" })) {
    neon.neon.Branch(`pr-${pull.number}`, { projectId: project.id, parentId: main.id, branchName: `pr-${pull.number}` })
  }
  return { host: endpoint.host }
})

thermite.component("planetscale", () => {
  const database = planetscale.planetscale.Database("catalog", { databaseName: "catalog", safeMigrations: true })
  const dev = planetscale.planetscale.Branch("dev", { database: database.name, base: "main" })
  planetscale.planetscale.DeployRequest("release", { database: database.name, from: dev.name, notes: "add product_tags" })
})

thermite.component("flags", () => {
  const flag = launchdarkly.launchdarkly.Flag("checkout-v2", { flagKey: "checkout-v2", variations: [true, false] })
  for (const name of ["production", "staging"]) {
    const environment = launchdarkly.launchdarkly.Environment(name, { environmentKey: name })
    launchdarkly.launchdarkly.FlagEnvironment(`checkout-v2-${name}`, { flag: flag.name, environment: environment.name, on: false, targets: [{ user: "beta-testers" }] })
  }
})

return { host: data.host }
