// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.realtimeKit.MeetingParticipant, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.realtimeKit.MeetingParticipant("case", {
  "appId": "thermite-test-app-id",
  "meetingId": "thermite-test-meeting-id",
  "customParticipantId": "192.0.2.1-updated",
  "presetName": "thermite-test-presetname"
})

return { id: made.id }
