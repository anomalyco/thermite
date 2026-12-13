// An in-place major version upgrade: irreversible, and it must not silently become a replace.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = thermite.component("db", () => {
  const params = aws.rds.ParameterGroup("pg", { family: "postgres16", parameters: { max_connections: "500", log_min_duration_statement: "250" } })

  // The rollback anchor: a snapshot of the cluster as it is, taken before the upgrade touches it. The cluster's
  // ID comes from a read, not from the record below: the snapshot has to be declared first so the cluster can
  // wait for it, and a program can't refer to a record above the line that declares it.
  const existing = aws.rds.findCluster({ clusterName: "main" })
  const snapshot = aws.rds.Snapshot("pre-16", { instanceId: existing.id, snapshotName: "pre-upgrade-16" })

  return aws.rds.Cluster(
    "main",
    {
      clusterName: "main",
      engine: "postgres",
      engineVersion: "16.2",
      allowMajorVersionUpgrade: true,
      parameterGroup: params.name,
      applyImmediately: true,
      masterUsername: "app",
      manageMasterUserPassword: true,
    },
    { protect: true, dependsOn: [snapshot] },
  )
})

return { endpoint: db.endpoint, version: db.liveEngineVersion }
