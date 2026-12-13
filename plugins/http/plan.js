// What the schema can't say about a request: it goes to an http: or https: URL, and it has one body or none.

// A value that isn't known yet, or a secret handle: plan() sees those as markers, and they are fine where text goes.
const marker = (value) => value !== null && typeof value === "object" && Object.keys(value).some((key) => key.startsWith("$"))

function refuse(message, fix) {
  return { refuse: { message, fix } }
}

function check(request, what) {
  if (typeof request.url === "string" && !/^https?:\/\//i.test(request.url)) {
    return refuse(what + " goes to \"" + request.url + "\", and a request goes to an http: or https: URL", "write the whole URL, with its scheme")
  }
  const sends = request.body !== undefined || request.json !== undefined
  if (request.body !== undefined && request.json !== undefined) {
    return refuse(what + " has a body and a json, and a request has one body", "remove one of the two: json is sent as application/json, and body as it is")
  }
  const method = request.method ?? (sends ? "POST" : "GET")
  if (sends && (method === "GET" || method === "HEAD")) {
    return refuse(what + " is a " + method + " with a body, and a " + method + " has none", "remove the body, or set method to \"POST\"")
  }
  return null
}

export function plan({ props }) {
  const wrong = check(props, "the request")
  if (wrong !== null) return wrong
  if (props.destroy !== undefined && !marker(props.destroy)) return check(props.destroy, "the destroy request") ?? {}
  return {}
}
