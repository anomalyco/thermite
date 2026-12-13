// The core stack owns the database every service stack migrates.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const db = aws.rds.Cluster("pg", {
  engine: "aurora-postgresql",
  masterUsername: "app",
  manageMasterUserPassword: true,
  databaseName: "app",
})
return { dbHost: db.endpoint, dbName: db.databaseName, dbPassword: db.masterPassword }
