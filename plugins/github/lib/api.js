// GitHub's REST API as the driver calls it: the credential chain, one request with its retries, and every failure
// as an error the engine can act on. Nothing here knows a resource type.
//
// The driver never holds the token. What it holds is a handle, as text: the host puts the token in where the
// request leaves the process (api.md, section 9.8).

const API = "https://api.github.com"
// The version of the API this plugin was written against.
const VERSION = "2022-11-28"
// How often one request is sent before its failure is the answer.
const MAX_ATTEMPTS = 5
// How many items a page of a list is asked to have, the most GitHub gives, and the most pages one list is read to.
const PAGE = 100
const MAX_PAGES = 100
// The wait before the second attempt. It doubles from there, with jitter, up to MAX_WAIT_MS.
const BACKOFF_MS = 500
const MAX_WAIT_MS = 20_000
// Requests that are safe to send twice.
const IDEMPOTENT = ["GET", "HEAD", "PUT", "PATCH", "DELETE"]
// The answers that send a request on to another address, and how often one request is sent on.
const MOVED = [301, 302, 307, 308]
const MAX_HOPS = 5
// What GitHub says, with 409 or 422, while it is still carrying out an earlier change of the same repository:
// one that was just made or renamed can't be renamed or deleted for a moment, which can be a quarter of a
// minute. Such a request is sent again more patiently than another.
const BUSY = ["conflicting repository operation is still in progress", "lock could not be acquired"]
const MAX_BUSY_ATTEMPTS = 8
const busy = (text) => BUSY.some((said) => text.includes(said))

// A failure a type declares: an error with a tag from its error set.
export function typed(tag, message, options = {}) {
  return Object.assign(new Error(message), { tag, transient: options.transient === true })
}

// What GitHub shows contradicts what the engine believes, or a credential is missing or refused: an error with
// one of the engine's codes, and the fix only this plugin knows.
export function coded(code, message, fix) {
  return Object.assign(new Error(message), { code, fix })
}

// The plugin's credential chain (design.md, section 7): the token of the instance's config, then GITHUB_TOKEN and
// GH_TOKEN of this machine, which is where GitHub Actions and the gh CLI keep theirs. Each is a handle here.
export function credentials(config) {
  if (typeof config.token === "string" && config.token !== "") return { token: config.token, via: "config token" }
  for (const name of ["GITHUB_TOKEN", "GH_TOKEN"]) {
    const found = env.get(name, { secret: true })
    if (found !== undefined) return { token: found, via: "env " + name }
  }
  throw coded(
    "E_NO_CREDENTIALS",
    "there is no GitHub token: the plugin's config has no token, and neither GITHUB_TOKEN nor GH_TOKEN is set",
    "set GITHUB_TOKEN in the environment, as with GITHUB_TOKEN=$(gh auth token), or give the plugin token: a secret handle",
  )
}

// What GitHub said was wrong, in one line.
function said(status, body) {
  if (body === null || typeof body !== "object") return "HTTP " + status
  const details = (Array.isArray(body.errors) ? body.errors : [])
    .map((error) => (typeof error === "string" ? error : [error.resource, error.field, error.code, error.message].filter((part) => typeof part === "string").join(" ")))
    .filter((detail) => detail !== "")
  return status + " " + (body.message ?? "") + (details.length === 0 ? "" : " (" + details.join("; ") + ")")
}

// A refusal of the API as a typed error. "codes" names what means something to the type that made the call: a
// text of the answer and the tag it is.
function failure(what, response, body, codes) {
  const status = response.status
  const message = "GitHub answered " + what + " with " + said(status, body)
  for (const [text, tag] of Object.entries(codes)) {
    if (message.includes(text)) return typed(tag, message)
  }
  if (busy(message)) return typed("github.Busy", message, { transient: true })
  const limited = status === 429 || (status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.get("retry-after") !== null))
  if (limited) return typed("github.RateLimited", message, { transient: true })
  if (status >= 500) return typed("github.Unavailable", message, { transient: true })
  if (status === 401) return typed("github.Unauthorized", message + ". The token in use is not one GitHub takes")
  if (status === 403) return typed("github.Forbidden", message + ". The token in use is not allowed to do this: it may lack a scope, such as delete_repo for deleting a repository")
  if (status === 404) return typed("github.NotFound", message)
  if (status === 409) return typed("github.Conflict", message)
  return typed("github.Invalid", message)
}

// The wait before a request is sent again: what GitHub asked for in Retry-After, in seconds, or else a backoff
// that doubles with every attempt and is spread by jitter.
async function pause(attempt, retryAfter) {
  const asked = typeof retryAfter === "string" && retryAfter.trim() !== "" ? Number(retryAfter) : NaN
  const jitter = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
  const backoff = BACKOFF_MS * 2 ** (attempt - 1) * (0.5 + jitter)
  await time.sleep(Math.min(MAX_WAIT_MS, Number.isFinite(asked) && asked >= 0 ? asked * 1000 : backoff))
}

const segment = (text) => encodeURIComponent(String(text))

// The API for one instance: its owner and its credential.
export function connect(config) {
  const { token, via } = credentials(config)
  // GITHUB_API_URL points the plugin at another server that speaks the API, as it does for GitHub's own tools:
  // GitHub Enterprise, or a test's fake.
  const base = (env.get("GITHUB_API_URL") ?? API).replace(/\/+$/, "")
  const owner = config.owner

  // One request, sent again while GitHub says to wait or doesn't answer. Resolves with the parsed answer, or with
  // null for something that isn't there when the caller asked with { missing: true }. "query" is added to the path,
  // "accept" asks for another media type than GitHub's JSON, and "seal" names the paths of the answer that are
  // secrets, which the host hands over as handles.
  async function request(method, path, options = {}) {
    const headers = { authorization: "Bearer " + token, accept: options.accept ?? "application/vnd.github+json", "x-github-api-version": VERSION }
    let body
    if (options.json !== undefined) {
      headers["content-type"] = "application/json"
      body = JSON.stringify(options.json)
    }
    const what = method + " " + path
    const query = Object.entries(options.query ?? {}).filter(([, value]) => value !== undefined && value !== null)
    let url = base + path + (query.length === 0 ? "" : (path.includes("?") ? "&" : "?") + query.map(([name, value]) => encodeURIComponent(name) + "=" + encodeURIComponent(String(value))).join("&"))
    let attempt = 1
    let hops = 0
    for (;;) {
      let response
      try {
        response = await fetch(url, { method, headers, body, redirect: "manual", ...(options.seal === undefined ? {} : { seal: options.seal }) })
      } catch (error) {
        // No answer: the network, or a timeout. Anything else is not the request's failure, and stays what it is.
        const unanswered = error.name === "TimeoutError" || (error instanceof TypeError && error.message.startsWith("fetch failed"))
        if (!unanswered) throw error
        if (attempt < MAX_ATTEMPTS && IDEMPOTENT.includes(method)) {
          await pause(attempt++)
          continue
        }
        throw typed("github.Unavailable", what + " got no answer: " + error.message, { transient: true })
      }
      const text = await response.text()
      // A repository that was renamed still answers to the name it had: GitHub sends the caller on to the
      // repository itself, with 301 for a read and 307 for a change, and wants the same request there. It is
      // sent on here, and only within the API, so that a change is sent on as the change it is.
      const onward = MOVED.includes(response.status) ? response.headers.get("location") : null
      if (onward !== null && hops < MAX_HOPS && new URL(onward, url).origin === new URL(base).origin) {
        url = new URL(onward, url).href
        hops++
        continue
      }
      // What GitHub refused for now is sent again after a wait: it asked for one, or it is busy with the
      // repository. So is what a server that failed may not have taken, when sending it twice does no harm.
      const occupied = (response.status === 409 || response.status === 422) && busy(text)
      const retryAfter = response.headers.get("retry-after")
      const exhausted = response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0"
      const waits = occupied || response.status === 429 || (response.status === 403 && retryAfter !== null) || exhausted
      const again = waits || (response.status >= 500 && IDEMPOTENT.includes(method))
      if (again && attempt < (occupied ? MAX_BUSY_ATTEMPTS : MAX_ATTEMPTS)) {
        let wait = retryAfter
        if (wait === null && exhausted) {
          const reset = Number(response.headers.get("x-ratelimit-reset"))
          if (Number.isFinite(reset)) wait = String(Math.max(0, reset - Date.now() / 1000))
        }
        await pause(attempt++, wait)
        continue
      }
      let parsed = null
      try {
        parsed = text === "" ? null : JSON.parse(text)
      } catch (error) {
        // Not JSON: an error page of a proxy on the way. The status says what happened.
      }
      if (response.ok) return parsed ?? {}
      if (options.missing === true && response.status === 404) return null
      throw failure(what, response, parsed, options.codes ?? {})
    }
  }

  // Every item of a list, which GitHub pages by number: the answer is the list, or the one list a record of the
  // answer holds ({ total_count, variables: [...] }). A page shorter than the one asked for is the last.
  async function list(path, query = {}, options = {}) {
    const size = options.size ?? PAGE
    const all = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const answer = await request("GET", path, { ...options, query: { ...query, per_page: size, page } })
      const lists = answer !== null && typeof answer === "object" && !Array.isArray(answer) ? Object.values(answer).filter(Array.isArray) : []
      const items = Array.isArray(answer) ? answer : lists.length === 1 ? lists[0] : []
      all.push(...items)
      if (items.length < size) return all
    }
    throw typed("github.Invalid", "GET " + path + " has more than " + MAX_PAGES + " pages")
  }

  return {
    owner,
    via,
    request,
    list,
    // The path of a repository of the instance's owner, and of something in it.
    repo: (name, rest = "") => "/repos/" + segment(owner) + "/" + segment(name) + rest,
    segment,
  }
}
