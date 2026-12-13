// Data that has to outlive its stack.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

aws.rds.Cluster(
  "audit-db",
  { clusterName: "audit", engine: "postgres", deletionProtection: true, masterUsername: "audit", manageMasterUserPassword: true },
  { retain: false },
)
aws.s3.Bucket("pii-exports", { versioning: true }, { retain: true })

return {}
