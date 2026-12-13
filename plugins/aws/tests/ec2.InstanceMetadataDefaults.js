// A case: the account's defaults of instance metadata in a region, against the fake: they are the whole account's.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.ec2.InstanceMetadataDefaults("defaults", { httpTokens: "required", httpPutResponseHopLimit: 2 })

return {}
