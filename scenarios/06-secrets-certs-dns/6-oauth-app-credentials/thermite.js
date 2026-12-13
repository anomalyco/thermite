// A GitHub App made through the API. Its private key exists once, at creation. A person has to install the app
// before the deployer that uses it can work.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const github = thermite.plugin("./plugins/fake", { account: "gh-anomalyco", region: "global" })

const app = github.github.App("deployer", { appName: "anoma-deployer", permissions: { contents: "read", deployments: "write" } })

// The read needs the app's ID, which doesn't exist before the first apply, so its result is pending on the first
// plan and the branch on it is a cut. Later it is a plain read: null until someone installs the app.
const installation = github.github.findInstallation({ appId: app.appId, org: "anomalyco" })

let installed = false
if (installation) {
  installed = true
  // The key is a secret output: a handle here, bytes only inside the plugin calls that take it.
  const key = aws.secretsmanager.Secret("ci-app-pem", { secretName: "ci/app-pem", value: app.pem })
  const build = aws.build.Build("deployer", {
    cwd: "./deployer",
    command: ["bun", "build", "index.ts"],
    inputs: [thermite.asset("./deployer").hash],
    env: { GH_APP_ID: app.appId, GH_APP_KEY: app.pem },
    output: "dist",
  })
  const role = aws.iam.Role("deployer", { service: "lambda.amazonaws.com" })
  aws.lambda.Function("deployer", { code: build.output, runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { GH_APP_KEY_ARN: key.arn } })
  aws.http.Request("app-token-smoke", { method: "GET", url: "https://api.github.fake.test/app", headers: { authorization: app.pem }, expect: { status: 200 }, triggers: [installation.id] })
}

return { appId: app.appId, installed }
