// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.logs.FieldExtractor, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.logs.FieldExtractor("case", {
  "extractor": "thermite-test-extractor",
  "rules": [
    {
      "fields": [
        {
          "expression": "(http.host eq \"thermite-test.dev.example.org\")",
          "name": "thermite-test-name"
        }
      ],
      "ref": "thermite-test",
      "description": "thermite-test-description-updated"
    }
  ]
})

return {}
