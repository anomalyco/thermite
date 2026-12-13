// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.stream.CaptionLanguage, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentVideo = cloudflare.stream.Video("parentvideo", {})

const made = cloudflare.stream.CaptionLanguage("case", {
  "identifier": parentVideo.id,
  "language": "thermite-test-language",
  "file": "@/example/tr.vtt-updated"
})

return {}
