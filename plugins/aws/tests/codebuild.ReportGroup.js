// A case: a report group of test reports kept by CodeBuild alone, free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.codebuild.ReportGroup("tests", { type: "TEST", exportConfig: { type: "NO_EXPORT" }, deleteReports: true, tags })

return {}
