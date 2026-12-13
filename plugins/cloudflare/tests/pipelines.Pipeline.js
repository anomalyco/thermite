// A case of "thermite plugin test" for cloudflare.pipelines.Pipeline: a stream of its own, and a pipeline from it into
// a sink that already exists in the dev account. A sink of its own needs R2 credentials, which a case can't carry.
// Cloudflare takes only letters, digits and underscores in these names.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const stream = cloudflare.pipelines.Stream("parent-stream", {
  "name": "thermite_test_pipeline_stream",
  "format": { "type": "json" },
  "schema": { "fields": [{ "name": "id", "type": "string", "required": true }] },
  "http": { "enabled": false, "authentication": false }
})

const made = cloudflare.pipelines.Pipeline("case", {
  "name": "thermite_test_pipeline",
  "sql": "insert into platform_dev_event_sink select * from " + stream.name + ";"
})

return { id: made.id }
