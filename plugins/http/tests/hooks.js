// A case of "thermite plugin test": a webhook registered by a request, as part of a deploy, and taken back by the
// request the resource's destroy names. A request is an effect: a crash sends it again, so it is a PUT, which is
// safe to send twice. A read of the API answers at plan.

const http = thermite.plugin("./plugins/http", {})

const hook = http.Request("deploys", {
  url: "http://hooks.thermite.test/hooks/deploys",
  method: "PUT",
  json: { target: "https://example.com/deploys", events: ["deploy"] },
  expect: { status: 200 },
  destroy: { url: "http://hooks.thermite.test/hooks/deploys", method: "DELETE", expect: { status: [204, 404] } },
})

return { status: hook.status, pong: http.get({ url: "http://hooks.thermite.test/ping" }).json.pong }
