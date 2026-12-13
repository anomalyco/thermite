// A case: an S3 Storage Lens configuration of the account's free metrics, turned off, free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.s3control.StorageLensConfiguration("free", {
  configId: "thermite-test-free",
  storageLensConfiguration: {
    enabled: false,
    accountLevel: { bucketLevel: {} },
    exclude: { regions: ["eu-west-1"] },
  },
  tags: { "thermite:test": "true" },
})

return {}
