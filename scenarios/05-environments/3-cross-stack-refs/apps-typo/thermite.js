// An application stack, deployed on its own schedule, inside the network the core stack owns.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const core = thermite.outputs("../core", { stage: thermite.stage })

const group = aws.ec2.SecurityGroup("fn", { vpcId: core.vpcIdentifier, description: "function egress", ingress: [{ port: 443, cidr: "0.0.0.0/0" }] })
const role = aws.iam.Role("fn", { service: "lambda.amazonaws.com" })
const fn = aws.lambda.Function("fn", {
  code: thermite.asset("./fn"),
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: role.arn,
  vpcConfig: { subnetIds: core.publicSubnetIds, securityGroupIds: [group.id] },
})
return { securityGroupId: group.id, function: fn.name }
