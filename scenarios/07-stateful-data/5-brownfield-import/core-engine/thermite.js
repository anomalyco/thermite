// Adopt a database that was made by hand, declared with another engine than the live one: the import would replace it.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = aws.rds.Cluster(
  "main",
  { clusterName: "core-prod", engine: "mysql", engineVersion: "15.7", instanceClass: "db.r7g.xlarge", storageEncrypted: true },
  { adopt: "core-prod", protect: true },
)

return { endpoint: db.endpoint }
