// A case: SES's identity of a domain, never verified, and its DKIM tokens, free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const identity = aws.ses.DomainIdentity("mail", { domain: "thermite-test-mail.example.com" })
aws.ses.DomainDkim("mail", { domain: "thermite-test-mail.example.com" }, { dependsOn: [identity] })

return {}
