// A comparison with a value that is known after apply: a boolean cut as well.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

const tier = db.liveEngineVersion === "16.4" ? "current" : "legacy"
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { tier } })

return {}
