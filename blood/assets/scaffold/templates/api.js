// How this plugin reaches its API: where it is, who the caller is, and what an answer means. Written by "thermite
// plugin new" from the API's description, and yours to change.

// Where the API is, unless the instance's config or the environment says otherwise: a test points it at a fake.
const API = "__BASE__"
const BASE_ENV = "__ENV___BASE_URL"
const TOKEN_ENV = "__ENV___TOKEN"

// A failure a type declares: an error with a tag.
export function typed(tag, message) {
  return Object.assign(new Error(message), { tag })
}

// What contradicts the engine's state: an error with one of its codes.
export function coded(code, message, fix) {
  return Object.assign(new Error(message), fix === undefined ? { code } : { code, fix })
}

// One request. Resolves with the parsed JSON of the answer, or with null for a 404 when { missing: true } says
// that nothing there is an answer.
export async function request(config, method, path, options = {}) {
  const base = (config.baseUrl ?? env.get(BASE_ENV) ?? API).replace(/\/+$/, "")
  const headers = { accept: "application/json" }
  // The credential is the instance's token, or the one in the environment. Either way it is a handle here: the
  // host puts the bytes in as the request leaves the process.
  const token = config.token ?? env.get(TOKEN_ENV, { secret: true })
  if (token !== undefined) headers["__AUTH_HEADER__"] = "__AUTH_PREFIX__" + token
  let body
  if (options.json !== undefined) {
    headers["content-type"] = "application/json"
    body = JSON.stringify(options.json)
  }
  const what = method + " " + path
  let response
  try {
    response = await fetch(base + path, { method, headers, body })
  } catch (error) {
    if (error.name === "TimeoutError" || error instanceof TypeError) throw typed("__NAME__.Unavailable", what + " got no answer: " + error.message)
    throw error
  }
  if (response.status === 404 && options.missing === true) return null
  const text = await response.text()
  if (response.status === 401 || response.status === 403) {
    throw typed("__NAME__.Unauthorized", what + " was refused (" + response.status + "): set " + TOKEN_ENV + ", or the token of the instance's config")
  }
  if (response.status === 429 || response.status >= 500) throw typed("__NAME__.Unavailable", what + " answered " + response.status)
  if (!response.ok) throw typed("__NAME__.Failed", what + " answered " + response.status + (text === "" ? "" : ": " + text.slice(0, 500)))
  return text === "" ? {} : JSON.parse(text)
}
