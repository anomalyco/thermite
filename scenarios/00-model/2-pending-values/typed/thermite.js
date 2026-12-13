// A string built around a pending number is still a string: a prop that takes a number says so.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

aws.elb.TargetGroup("replica", { vpcId: "vpc-123", port: `${db.port}/tcp` })

return {}
