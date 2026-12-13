// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.waitingRooms.Event, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const parentWaitingRoom = cloudflare.waitingRooms.WaitingRoom("parentwaitingroom", {
  "zoneId": zone.id,
  "host": "thermite-test.dev.example.org",
  "newUsersPerMinute": 1,
  "totalActiveUsers": 1
})

const made = cloudflare.waitingRooms.Event("case", {
  "zoneId": zone.id,
  "waitingRoomId": parentWaitingRoom.id,
  "eventEndTime": "2021-09-28T17:00:00Z",
  "eventStartTime": "2021-09-28T15:30:00Z",
  "customPageHtml": "thermite-test-updated"
})

return { id: made.id }
