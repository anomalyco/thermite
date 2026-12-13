// + with a number is arithmetic, also on a pending number: a cut at the call that gets it. With text it builds a string.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

const label = "port-" + db.port // text: the value flows
const nextPort = db.port + 1 // arithmetic: a cut
aws.elb.TargetGroup("replica", { vpcId: "vpc-123", port: nextPort, protocol: label })

return {}
