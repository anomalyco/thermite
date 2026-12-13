// Restore under the same name. The name is unique, so the old cluster has to be gone before the new one exists.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const db = aws.rds.ClusterFromSnapshot("main", { clusterName: "main", snapshotId: "snap-2026-12-01", engine: "postgres", engineVersion: "15.7" })
return { endpoint: db.endpoint }
