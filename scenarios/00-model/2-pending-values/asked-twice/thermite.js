// Questions about one value that is known after apply share one assumption: whether the read finds the app's
// installation. A branch on it, a comparison of it with null and with undefined and a second branch on it make two
// previews, one for each answer, and the comparisons used as data are answered in each.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const app = aws.github.App("deployer", { appName: "anoma-deployer", permissions: { contents: "read" } })
const installation = aws.github.findInstallation({ appId: app.appId, org: "anomalyco" })
if (installation) {
  aws.s3.Bucket("installed", {})
}

return {
  installed: installation !== null && installation !== undefined,
  state: installation ? "installed" : "waiting",
}
