// Everything a value that is known after apply can do without stopping the plan.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

// 1. A prop, an array, an object, a spread: the value is passed along.
const tags = { owner: "platform", bucket: bucket.name }
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { ...tags, both: [bucket.arn, db.endpoint] } })

// 2. A template and a concatenation: the string keeps its parts.
const url = `postgres://app@${db.endpoint}:${db.port}/app`
const objects = bucket.arn + "/*"

// 3. JSON.stringify: one string, and its pending parts stay parts.
const policy = JSON.stringify({ Statement: [{ Effect: "Allow", Action: "s3:GetObject", Resource: [bucket.arn, objects] }] })
aws.s3.BucketPolicy("data", { bucket: bucket.name, policy })

// 4. A literal index and a field of a list whose shape the type declares.
const first = cert.validationRecords[0]
aws.dns.Record("validate", { zoneId: "zone-shop", type: first.type, name: first.name, content: first.value })

// 5. Questions with one answer whatever the value turns out to be: a branch on one is no cut.
const kind = typeof db.port === "number" ? "number" : "other" // the type's schema says it is a number
const present = bucket.arn !== null ? "yes" : "no" // an output is null only if its type says it can be
const label = url ? "has-url" : "no-url" // a template with text around its parts is never empty

aws.lambda.Function("api", {
  code: thermite.asset("./fn"),
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: "arn:fake:iam::111111111111:role/api",
  environment: { DATABASE_URL: url, KIND: kind, PRESENT: present, LABEL: label },
})

return { url, policy }
