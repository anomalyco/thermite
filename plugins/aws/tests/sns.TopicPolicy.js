// A case: a topic and a policy that lets the account publish to it, both free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const topic = aws.sns.Topic("policed", { name: "thermite-test-policed", tags })
aws.sns.TopicPolicy("policed", {
  arn: topic.arn,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "publish", Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: "SNS:Publish", Resource: "arn:aws:sns:us-east-1:123456789012:thermite-test-policed" }] }),
})

return {}
