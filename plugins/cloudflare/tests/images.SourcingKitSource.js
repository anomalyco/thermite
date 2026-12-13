// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.images.SourcingKitSource, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.images.SourcingKitSource("case", {
  "bucket": "my-images-bucket",
  "secret": {},
  "vendor": "s3"
})

return { id: made.id }
