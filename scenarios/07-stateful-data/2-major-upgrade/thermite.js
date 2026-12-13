// An in-place major version upgrade: irreversible, and it must not silently become a replace.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = thermite.component("db", () => {
  const params = aws.rds.ParameterGroup("pg", { family: "postgres15", parameters: { max_connections: "500", log_min_duration_statement: "250" } })

  return aws.rds.Cluster(
    "main",
    {
      clusterName: "main",
      engine: "postgres",
      engineVersion: "15.7",
      parameterGroup: params.name,
      applyImmediately: true,
      masterUsername: "app",
      manageMasterUserPassword: true,
    },
    { protect: true },
  )
})

return { endpoint: db.endpoint, version: db.liveEngineVersion }
