// The cluster as it runs today.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const db = aws.rds.Cluster("main", { clusterName: "main", engine: "postgres", engineVersion: "15.7" })
return { endpoint: db.endpoint }
