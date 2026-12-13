// The update of the case: another hop limit, and the endpoint named.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.ec2.InstanceMetadataDefaults("defaults", { httpTokens: "required", httpPutResponseHopLimit: 3, httpEndpoint: "enabled" })

return {}
