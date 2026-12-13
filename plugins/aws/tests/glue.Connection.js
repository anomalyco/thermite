// A case: a JDBC connection of the Data Catalog to a database that isn't there, free until a job uses it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.glue.Connection("warehouse", {
  connectionType: "JDBC",
  connectionProperties: { JDBC_CONNECTION_URL: "jdbc:mysql://thermite-test.invalid:3306/warehouse", USERNAME: "thermite", PASSWORD: "not-a-secret" },
  description: "made by the thermite tests",
  tags,
})

return {}
