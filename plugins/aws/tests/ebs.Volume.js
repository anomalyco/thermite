// A case: a volume of 1 GiB and a snapshot of it, a fraction of a cent for the minutes they are kept.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const volume = aws.ebs.Volume("data", { availabilityZone: "us-east-1a", size: 1, type: "gp3", tags })
aws.ebs.Snapshot("data", { volumeId: volume.id, description: "made by the thermite tests", tags })

return {}
