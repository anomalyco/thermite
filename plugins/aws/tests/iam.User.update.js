const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const user = aws.iam.User("person", { path: "/thermite/again/", tags: { "thermite:test": "true" } })
const group = aws.iam.Group("team", { path: "/thermite/again/" })
aws.iam.UserPolicy("person", { user: user.name, policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "s3:GetBucketLocation", Resource: "*" }] }) })
aws.iam.GroupPolicy("team", { group: group.name, policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "sqs:GetQueueUrl", Resource: "*" }] }) })
aws.iam.UserPolicyAttachment("person", { user: user.name, policyArn: "arn:aws:iam::aws:policy/AWSDenyAll" })
aws.iam.GroupPolicyAttachment("team", { group: group.name, policyArn: "arn:aws:iam::aws:policy/AWSDenyAll" })

const role = aws.iam.Role("machine", { assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "ec2.amazonaws.com" }, Action: "sts:AssumeRole" }] }), tags: { "thermite:test": "true" } })
const profile = aws.iam.InstanceProfile("machine", { role: role.name, tags: { "thermite:test": "true" } })

return { user: user.arn, group: group.arn, profile: profile.arn }
