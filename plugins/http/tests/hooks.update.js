// The program of hooks.js after an edit: the request with other props is sent again.

const http = thermite.plugin("./plugins/http", {})

const hook = http.Request("deploys", {
  url: "http://hooks.thermite.test/hooks/deploys",
  method: "PUT",
  json: { target: "https://example.com/deploys", events: ["deploy", "rollback"] },
  expect: { status: 200 },
  destroy: { url: "http://hooks.thermite.test/hooks/deploys", method: "DELETE", expect: { status: [204, 404] } },
})

return { status: hook.status, pong: http.get({ url: "http://hooks.thermite.test/ping" }).json.pong }
