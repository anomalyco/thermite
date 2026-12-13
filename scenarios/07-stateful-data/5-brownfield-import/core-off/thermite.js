// Adopt a database that was made by hand. Adoption is import: it creates nothing and changes nothing.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = aws.rds.Cluster(
  "main",
  { clusterName: "core-prod", engine: "postgres", engineVersion: "15.7", instanceClass: "db.r6g.xlarge", storageEncrypted: true },
  { adopt: "core-prod", protect: true },
)

return { endpoint: db.endpoint }
