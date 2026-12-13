// A branch on a boolean that is known after apply: a cut with a preview of each answer.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

if (db.isMultiAz) {
  aws.cloudwatch.Alarm("replica-lag", { namespace: "AWS/RDS", metric: "ReplicaLag", threshold: 30 })
}

return {}
