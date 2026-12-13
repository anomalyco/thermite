// Restore a snapshot to a new cluster, verify it, then point the database's DNS name at it.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const snapshotId = "snap-2026-12-01"

const restored = aws.rds.ClusterFromSnapshot("main-restore", { clusterName: "main-restore", snapshotId, engine: "postgres", engineVersion: "15.7", instanceClass: "db.r7g.xlarge", multiAz: true })
const verified = aws.http.Request(
  "verify-restore",
  { method: "GET", url: `https://${restored.endpoint}/status`, expect: { status: "available" }, triggers: [restored.instanceId] },
  { retry: { attempts: 60 } },
)
aws.dns.Record("db", { zoneId: "zone-anomaly", type: "CNAME", name: "db", content: restored.endpoint }, { dependsOn: [verified] })

// A created value decides structure: a boolean cut with previews.
if (restored.isMultiAz) {
  aws.cloudwatch.Alarm("replica-lag", { namespace: "AWS/RDS", metric: "ReplicaLag", threshold: 30, dimensions: { cluster: restored.instanceId } })
}

return { endpoint: restored.endpoint }
