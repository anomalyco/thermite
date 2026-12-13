// A case: the scripts a notebook instance would run when it is made and started, free while no instance runs them.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.sagemaker.NotebookInstanceLifecycleConfiguration("scripts", {
  onCreate: "IyEvYmluL2Jhc2gKZWNobyBjcmVhdGVkCg==",
  onStart: "IyEvYmluL2Jhc2gKZWNobyBzdGFydGVkCg==",
  tags,
})

return {}
