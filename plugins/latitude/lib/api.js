// Latitude.sh's API as the driver calls it: the credential chain, one request with its retries, the JSON:API
// envelope, lists a page at a time, and every failure as an error the engine can act on. Nothing here knows a resource
// type. What it does is what Latitude.sh's API description (pinned in factory/latitude/pins.json) and its
// documentation say: the key in a bearer authorization header (latitude.sh/docs/api-reference/authentication), the
// version in API-Version (.../versioning), pages by page[number] and page[size] (.../pagination), and a request over
// the rate limit answered 429 with the seconds to wait in meta.retry_after (.../rate-limits).
//
// The driver never holds the API key. What it holds is a handle, as text: the host puts the key in where the request
// leaves the process (api.md, section 9.8).

const API = "https://api.latitude.sh"
// The version of the API the plugin was generated from: the description's.
const VERSION = "2023-06-01"
// How often one request is sent before its failure is the answer.
const MAX_ATTEMPTS = 5
// The wait before the second attempt. It doubles from there, with jitter, up to MAX_WAIT_MS.
const BACKOFF_MS = 500
const MAX_WAIT_MS = 60_000
// How many items a page of a list is asked to have, and the most pages one list is read to.
const PAGE = 100
const MAX_PAGES = 100
// Requests that are safe to send twice. A POST is sent again only when the API said it took none of it.
const IDEMPOTENT = ["GET", "HEAD", "PUT", "PATCH", "DELETE"]

// A failure a type declares: an error with a tag from its error set.
export function typed(tag, message, options = {}) {
  return Object.assign(new Error(message), { tag, transient: options.transient === true })
}

// What the platform shows contradicts what the engine believes, or a credential is missing or refused: an error
// with one of the engine's codes, and the fix only this plugin knows.
export function coded(code, message, fix) {
  return Object.assign(new Error(message), { code, fix })
}

// The plugin's credential chain (design.md, section 7): the apiToken of the instance's config, then
// LATITUDESH_AUTH_TOKEN, the variable Latitude.sh's documentation has an API key exported as. Each is a handle here.
export function credentials(config) {
  if (typeof config.apiToken === "string" && config.apiToken !== "") return { token: config.apiToken, via: "config apiToken" }
  const found = env.get("LATITUDESH_AUTH_TOKEN", { secret: true })
  if (found !== undefined) return { token: found, via: "env LATITUDESH_AUTH_TOKEN" }
  throw coded(
    "E_NO_CREDENTIALS",
    "there is no Latitude.sh API key: the plugin's config has no apiToken, and LATITUDESH_AUTH_TOKEN is not set",
    "set LATITUDESH_AUTH_TOKEN in the environment to an API key of the team, or give the plugin apiToken: a secret handle, such as thermite.secret(\"latitude\")",
  )
}

// What the API said was wrong, in one line: its error objects, { code, status, title, detail }.
function said(status, body) {
  const errors = body !== null && typeof body === "object" && Array.isArray(body.errors) ? body.errors : []
  if (errors.length === 0) return "HTTP " + status
  return errors.map((error) => [error.code, error.title, error.detail].filter((part) => typeof part === "string" && part !== "").join(": ")).join("; ")
}

// A refusal of the API as a typed error. "codes" names what means something to the type that made the call: an error
// code, as the API spells it, and its tag. Everything else is one of the errors every type declares.
function failure(what, status, body, codes) {
  const message = "Latitude.sh answered " + what + " with " + status + " " + said(status, body)
  const errors = body !== null && typeof body === "object" && Array.isArray(body.errors) ? body.errors : []
  for (const error of errors) {
    const tag = codes[String(error.code ?? "")]
    if (tag !== undefined) return typed(tag, message)
  }
  if (status === 429) return typed("latitude.RateLimited", message, { transient: true })
  if (status >= 500) return typed("latitude.Unavailable", message, { transient: true })
  if (status === 401) return typed("latitude.Unauthorized", message + ". The API key in use is not one Latitude.sh takes")
  if (status === 403) return typed("latitude.Forbidden", message + ". The API key in use is not allowed to do this: it may be read-only, or limited to other addresses")
  if (status === 404) return typed("latitude.NotFound", message)
  if (status === 409) return typed("latitude.Conflict", message)
  return typed("latitude.Invalid", message)
}

// The wait before a request is sent again: what the API asked for, in seconds, or else a backoff that doubles with
// every attempt and is spread by jitter.
async function pause(attempt, asked) {
  const seconds = typeof asked === "number" ? asked : typeof asked === "string" && asked.trim() !== "" ? Number(asked) : NaN
  const jitter = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
  const backoff = BACKOFF_MS * 2 ** (attempt - 1) * (0.5 + jitter)
  await time.sleep(Math.min(MAX_WAIT_MS, Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : backoff))
}

// A resource of the API, { id, type, attributes }, as one flat record: its attributes beside its ID.
export const flat = (resource) => (resource === null || typeof resource !== "object" || Array.isArray(resource) ? resource : { ...(resource.attributes ?? {}), id: resource.id ?? null })

// The API for one instance: its credential.
export function connect(config) {
  const { token, via } = credentials(config)
  // LATITUDESH_API_URL points the plugin at another server that speaks the API: a test's fake.
  const base = (env.get("LATITUDESH_API_URL") ?? API).replace(/\/+$/, "")

  // One request, sent again while the API says to wait or doesn't answer. Resolves with the parsed answer, {} for one
  // without a body, or null for something that isn't there when the caller asked with { missing: true }.
  async function request(method, path, options = {}) {
    const query = Object.entries(options.query ?? {}).filter(([, value]) => value !== undefined && value !== null)
    const url = base + path + (query.length === 0 ? "" : (path.includes("?") ? "&" : "?") + query.map(([name, value]) => encodeURIComponent(name) + "=" + encodeURIComponent(String(value))).join("&"))
    const headers = { authorization: "Bearer " + token, accept: "application/vnd.api+json", "api-version": VERSION }
    let body
    if (options.json !== undefined) {
      headers["content-type"] = "application/json"
      body = JSON.stringify(options.json)
    }
    const what = method + " " + path
    for (let attempt = 1; ; attempt++) {
      let response
      try {
        response = await fetch(url, { method, headers, body, ...(options.seal === undefined ? {} : { seal: options.seal }) })
      } catch (error) {
        // No answer: the network, or a timeout. Anything else is not the request's failure, and stays what it is.
        const unanswered = error.name === "TimeoutError" || (error instanceof TypeError && error.message.startsWith("fetch failed"))
        if (!unanswered) throw error
        if (attempt < MAX_ATTEMPTS && IDEMPOTENT.includes(method)) {
          await pause(attempt)
          continue
        }
        throw typed("latitude.Unavailable", what + " got no answer: " + error.message, { transient: true })
      }
      const text = await response.text()
      let parsed = null
      try {
        parsed = text === "" ? null : JSON.parse(text)
      } catch (error) {
        // Not JSON: an error page of a proxy on the way. The status says what happened.
      }
      // Over the rate limit the API says how long to wait, in its error's meta; a server that failed may not have
      // taken a request that is safe to send twice.
      const again = response.status === 429 || (response.status >= 500 && IDEMPOTENT.includes(method))
      if (again && attempt < MAX_ATTEMPTS) {
        const errors = parsed !== null && Array.isArray(parsed.errors) ? parsed.errors : []
        const asked = errors.map((error) => (error.meta ?? {}).retry_after).find((seconds) => typeof seconds === "number")
        await pause(attempt, asked ?? response.headers.get("retry-after"))
        continue
      }
      if (response.ok) return parsed ?? {}
      if (options.missing === true && response.status === 404) return null
      throw failure(what, response.status, parsed, options.codes ?? {})
    }
  }

  // One resource of an answer, flat: what data holds, or its first item where the API answers a list of one (the
  // team). Null for one that isn't there, when the caller asked with { missing: true }.
  async function one(method, path, options) {
    const answer = await request(method, path, options)
    if (answer === null) return null
    const data = Array.isArray(answer.data) ? answer.data[0] : answer.data
    return data === undefined || data === null ? (method === "GET" ? null : {}) : flat(data)
  }

  // Every resource of a list, flat, a page at a time, to the first page that has nothing: the description gives a page
  // no largest size, so a page shorter than the one asked for may be one the API cut short. A list the description
  // doesn't page (tags) answers every page with all it has: a page that begins as the first did is the first again.
  async function list(path, query = {}, options = {}) {
    const all = []
    let first = null
    for (let page = 1; page <= MAX_PAGES; page++) {
      const answer = await request("GET", path, { ...options, query: { ...query, "page[size]": PAGE, "page[number]": page } })
      const items = answer !== null && Array.isArray(answer.data) ? answer.data : []
      if (items.length === 0) return all
      if (page === 1) first = items[0]?.id ?? null
      else if (first !== null && items[0]?.id === first) return all
      all.push(...items.map(flat))
    }
    throw typed("latitude.Invalid", "GET " + path + " has more than " + MAX_PAGES + " pages")
  }

  return { via, request, one, list }
}
