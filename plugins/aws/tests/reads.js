// A case of the plugin's reads: who the credentials are, the region, its zones, the newest Amazon Linux image, and a
// public parameter of Systems Manager, as a handle. A queue takes what they say, so the reads run before it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const me = aws.getCallerIdentity({})
const region = aws.getRegion({})
const zones = aws.getAvailabilityZones({})
const image = aws.ec2.getAmi({ owners: ["amazon"], filters: { name: "al2023-ami-2023*-x86_64", state: "available" } })
const latest = aws.ssm.getParameter({ name: "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64" })

const queue = aws.sqs.Queue("reads", { tags: { "thermite:test": "true", account: me.accountId, region: region.name, zone: zones.names[0], image: image.id } })

return { account: me.accountId, zone: zones.names[0], image: image.id, latest: latest.value, queue: queue.url }
