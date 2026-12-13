// What labels couldn't see before the derivation hook: arithmetic that gives the placeholder's own number back is a cut
// where it is. (A spread of a pending list is pending: see spread/.)
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

// 1. A spread of a list whose length is known after apply copies nothing.
const copy = { ...cert.validationRecords }

// 2. Arithmetic that gives the placeholder's own number back passes the value on whole: the smaller of the port and 1024.
const capped = Math.min(db.port, 1024)

return { copy, capped }
