// A landing zone: the org stack creates member accounts and deploys into each of them.
const org = thermite.plugin("./plugins/fake", { account: "999999999999", region: "us-east-1" })

const members = ["staging", "prod", "sandbox"].map((env) => {
  const account = org.organizations.Account(`member-${env}`, { email: `aws+${env}@example.org`, accountName: `shop-${env}` }, { retain: true })
  // An instance per member account. Its target is an account that doesn't exist yet, so the instance is pending:
  // what is declared under it is planned now and applied once the account exists.
  const member = thermite.plugin("./plugins/fake", {
    account: account.id,
    region: "us-east-1",
    role: `arn:fake:iam::${account.id}:role/OrganizationAccountAccessRole`,
  })
  member.s3.Bucket(`assets-${env}`, { tags: { env } }) // the env is in the ID: the instance isn't part of a key
  member.iam.Role(`deploy-${env}`, { service: "cloudformation.amazonaws.com" })
  return account.id
})

org.cloudformation.StackSet("guardrails", { targetOu: "app", template: thermite.asset("./guardrails.cfn.json"), autoDeploy: true })

return { members }
