// A case: a secret's resource policy, which lets the account read it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const secret = aws.secretsmanager.Secret("guarded", { description: "made by the thermite tests", tags })
aws.secretsmanager.SecretPolicy("guarded", {
  secretArn: secret.arn,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: "secretsmanager:GetSecretValue", Resource: "*" }] }),
})

return {}
