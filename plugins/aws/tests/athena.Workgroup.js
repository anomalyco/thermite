// A case: an Athena workgroup whose queries may scan at most a GB each.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.athena.Workgroup("queries", { description: "the tests' queries", configuration: { bytesScannedCutoffPerQuery: 1073741824, enforceWorkgroupConfiguration: true, publishCloudwatchMetricsEnabled: false }, tags })

return {}
