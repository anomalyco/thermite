// A case: a Data Catalog database with a table of CSV in S3, and an Athena query of it saved by name, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const db = aws.glue.CatalogDatabase("catalog", { description: "made by the thermite tests", tags })
aws.glue.CatalogTable("events", {
  databaseName: db.name,
  tableType: "EXTERNAL_TABLE",
  parameters: { classification: "csv" },
  storageDescriptor: {
    location: "s3://thermite-test-nowhere/events/",
    inputFormat: "org.apache.hadoop.mapred.TextInputFormat",
    outputFormat: "org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat",
    columns: [{ name: "id", type: "string" }],
  },
})
aws.athena.NamedQuery("events", { database: db.name, query: "SELECT * FROM events LIMIT 10" })

return {}
