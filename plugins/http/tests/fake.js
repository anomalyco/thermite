// A fake of a small API of webhooks, for "thermite plugin test": what the http plugin's requests do to it, kept in
// memory. The driver sends everything through HTTP_PROXY, which the test points at the fake, so a request reaches it
// whatever host it names.
//
// handle() gets one request, { method, path, query, headers, body }, and what the fake holds, and returns
// { status, headers, body, state }. It is pure: what it remembers is the state it hands back.

const answer = (status, body, state) => ({ status, body, state })

function without(map, key) {
  const rest = { ...map }
  delete rest[key]
  return rest
}

export function handle(request, state) {
  const hooks = state.hooks ?? {}
  const parts = request.path.split("/").filter((part) => part !== "")
  if (request.method === "GET" && request.path === "/ping") return answer(200, { pong: true }, state)
  if (parts[0] !== "hooks" || parts.length !== 2) return answer(404, { message: "not found" }, state)
  const name = decodeURIComponent(parts[1])
  if (request.method === "PUT") {
    // A PUT says what the hook is: sent twice, it is the same hook.
    const hook = { name, ...(request.body ?? {}) }
    return answer(200, hook, { ...state, hooks: { ...hooks, [name]: hook } })
  }
  if (request.method === "GET") return hooks[name] === undefined ? answer(404, { message: "no hook " + name }, state) : answer(200, hooks[name], state)
  if (request.method === "DELETE") return answer(204, null, { ...state, hooks: without(hooks, name) })
  return answer(405, { message: request.method + " is not allowed here" }, state)
}
