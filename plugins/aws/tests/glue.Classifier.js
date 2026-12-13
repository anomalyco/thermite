// A case: Glue's classifiers of grok and of CSV, and a partition index of a table of a database, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.glue.Classifier("logs", { name: "thermite-test-logs", grokClassifier: { classification: "thermite-logs", grokPattern: "%{TIMESTAMP_ISO8601:at} %{GREEDYDATA:message}" } })
aws.glue.Classifier("rows", { name: "thermite-test-rows", csvClassifier: { delimiter: ",", quoteSymbol: "\"", containsHeader: "PRESENT", headers: ["at", "message"] } })

const database = aws.glue.CatalogDatabase("indexed", { name: "thermite_test_indexed" })
const table = aws.glue.CatalogTable("events", {
  databaseName: database.name,
  name: "thermite_test_events",
  tableType: "EXTERNAL_TABLE",
  partitionKeys: [{ name: "day", type: "string" }],
  storageDescriptor: { location: "s3://thermite-test-nowhere/events/", columns: [{ name: "message", type: "string" }] },
})
aws.glue.PartitionIndex("by-day", { databaseName: database.name, tableName: table.name, partitionIndex: { indexName: "by_day", keys: ["day"] } })

return {}
