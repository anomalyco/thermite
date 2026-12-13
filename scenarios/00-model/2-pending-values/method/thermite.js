// A method of a value that is known after apply gives a value computed from it: a cut at the call that gets it.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

const upper = bucket.name.toUpperCase()
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { upper } })

return {}
