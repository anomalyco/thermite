// The Cloudflare API as the driver calls it: the credential chain, one request with its retries, the envelope taken
// off, pagination, and every failure as an error the engine can act on. Nothing here knows a resource type.
//
// The driver never holds the API token. What it holds is a handle, as text: the host puts the token in where the
// request leaves the process (api.md, section 9.8).

const API = "https://api.cloudflare.com/client/v4"
// How often one request is sent before its failure is the answer.
const MAX_ATTEMPTS = 5
// The wait before the second attempt. It doubles from there, with jitter, up to MAX_WAIT_MS.
const BACKOFF_MS = 400
const MAX_WAIT_MS = 30_000
// The most pages one list is read to. Past it something is wrong with the paging, not with the account.
const MAX_PAGES = 1_000
// Requests that are safe to send twice. A POST is sent again only when Cloudflare said it took none of it.
const IDEMPOTENT = ["GET", "HEAD", "PUT", "PATCH", "DELETE"]

// A failure a type declares: an error with a tag from its error set.
export function typed(tag, message, options = {}) {
  return Object.assign(new Error(message), { tag, transient: options.transient === true })
}

// What the cloud shows contradicts what the engine believes, or a credential is missing or refused: an error with
// one of the engine's codes, and the fix only this plugin knows.
export function coded(code, message, fix) {
  return Object.assign(new Error(message), { code, fix })
}

// The plugin's credential chain (design.md, section 7): the apiToken of the instance's config, then
// CLOUDFLARE_API_TOKEN of this machine. Either is a handle here.
export function credentials(config) {
  if (typeof config.apiToken === "string" && config.apiToken !== "") return { token: config.apiToken, via: "config apiToken" }
  const fromEnvironment = env.get("CLOUDFLARE_API_TOKEN", { secret: true })
  if (fromEnvironment !== undefined) return { token: fromEnvironment, via: "env CLOUDFLARE_API_TOKEN" }
  throw coded(
    "E_NO_CREDENTIALS",
    "there is no Cloudflare API token: the plugin's config has no apiToken, and CLOUDFLARE_API_TOKEN is not set",
    "set CLOUDFLARE_API_TOKEN in the environment, or give the plugin apiToken: a secret handle, such as thermite.secret(\"cloudflare\")",
  )
}

const said = (errors, status) =>
  errors.length === 0 ? "HTTP " + status : errors.map((error) => error.code + " " + error.message).join("; ")

// A refusal of the API as a typed error. "codes" names the error codes that mean something to the type that made
// the call; everything else is one of the errors every type declares.
function failure(what, status, errors, codes) {
  const message = "Cloudflare answered " + what + " with " + said(errors, status)
  for (const error of errors) {
    if (codes[error.code] !== undefined) return typed(codes[error.code], message)
  }
  if (status === 429) return typed("cloudflare.RateLimited", message, { transient: true })
  if (status >= 500) return typed("cloudflare.Unavailable", message, { transient: true })
  // 10000 is "Authentication error", 9109 "Unauthorized to access requested resource", 6003 a malformed header.
  if (status === 401 || status === 403 || errors.some((error) => [10000, 9109, 6003].includes(error.code))) {
    return typed("cloudflare.Unauthorized", message + ". The API token in use is not allowed to do this")
  }
  if (status === 404) return typed("cloudflare.NotFound", message)
  if (status === 409) return typed("cloudflare.Conflict", message)
  return typed("cloudflare.InvalidRequest", message)
}

// The wait before a request is sent again: what Cloudflare asked for in Retry-After, in seconds, or else a backoff
// that doubles with every attempt and is spread by jitter, so that calls made together don't come back together.
async function pause(attempt, retryAfter) {
  const asked = typeof retryAfter === "string" && retryAfter.trim() !== "" ? Number(retryAfter) : NaN
  const jitter = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
  const backoff = BACKOFF_MS * 2 ** (attempt - 1) * (0.5 + jitter)
  await time.sleep(Math.min(MAX_WAIT_MS, Number.isFinite(asked) && asked >= 0 ? asked * 1000 : backoff))
}

// The API for one instance: its account and its credential.
export function connect(config) {
  const { token, via } = credentials(config)
  // CLOUDFLARE_BASE_URL points the plugin at another server that speaks the API, as it does for Cloudflare's own
  // SDKs: a test's.
  const base = (env.get("CLOUDFLARE_BASE_URL") ?? API).replace(/\/+$/, "")
  const account = config.accountId

  // One request, sent again while Cloudflare says to wait or doesn't answer. Resolves with the response and its
  // parsed envelope: { response, body }.
  async function send(method, path, options = {}) {
    const url = new URL(base + path)
    for (const [name, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(name, String(value))
    }
    const headers = { authorization: "Bearer " + token, ...(options.headers ?? {}) }
    let body = options.form
    if (options.json !== undefined) {
      headers["content-type"] = "application/json"
      body = JSON.stringify(options.json)
    }
    const what = method + " " + path
    for (let attempt = 1; ; attempt++) {
      let response
      try {
        // The host bounds every wait of a request: for the connection, for the response's head, for each read.
        // "seal" names the paths of the answer that are secrets: the host hands them over as handles.
        response = await fetch(url.href, { method, headers, body, ...(options.seal === undefined ? {} : { seal: options.seal }) })
      } catch (error) {
        // No answer: the network, or a timeout. Anything else is not the request's failure, and stays what it is.
        const unanswered = error.name === "TimeoutError" || (error instanceof TypeError && error.message.startsWith("fetch failed"))
        if (!unanswered) throw error
        if (attempt < MAX_ATTEMPTS && IDEMPOTENT.includes(method)) {
          await pause(attempt)
          continue
        }
        throw typed("cloudflare.Unavailable", what + " got no answer: " + error.message, { transient: true })
      }
      const again = response.status === 429 || (response.status >= 500 && IDEMPOTENT.includes(method))
      if (again && attempt < MAX_ATTEMPTS) {
        // What is let go of may be an error page, which a request whose answer has secrets in it can't read.
        await response.text().catch(() => "")
        await pause(attempt, response.headers.get("retry-after"))
        continue
      }
      if (options.raw === true && response.ok) return { response, body: null }
      let parsed = null
      try {
        parsed = JSON.parse(await response.text())
      } catch (error) {
        // Not JSON: an error page of a proxy on the way, which the host withholds when a secret was to be taken
        // out of it. The status says what happened.
      }
      return { response, body: parsed }
    }
  }

  // One call: its result, or null for something that isn't there when the caller asked with { missing: true }.
  async function envelope(method, path, options = {}) {
    const { response, body } = await send(method, path, options)
    const errors = Array.isArray(body?.errors) ? body.errors : []
    // The result is in result, and in data for a few of Cloudflare's newer APIs, as AI Gateway's routes.
    if (response.ok && (body === null || body.success !== false)) return { response, result: body?.result ?? body?.data ?? null, info: body?.result_info ?? null }
    if (options.missing === true && response.status === 404) return { response, result: null, info: null }
    throw failure(method + " " + path, response.status, errors, options.codes ?? {})
  }

  async function request(method, path, options) {
    return (await envelope(method, path, options)).result
  }

  // Every item of a list that is paged by number.
  async function list(path, query = {}, options = {}) {
    const size = options.size ?? 100
    const all = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { result, info } = await envelope("GET", path, { ...options, query: { ...query, page, per_page: size } })
      // A list is the result, or the one list a record of a result holds: { buckets: [...] }, { automations: [...] }.
      const lists = result !== null && typeof result === "object" && !Array.isArray(result) ? Object.values(result).filter(Array.isArray) : []
      const items = Array.isArray(result) ? result : lists.length === 1 ? lists[0] : []
      all.push(...items)
      const pages = info?.total_pages ?? (info?.total_count === undefined ? undefined : Math.ceil(info.total_count / size))
      if (items.length === 0 || (pages === undefined ? items.length < size : page >= pages)) return all
    }
    throw typed("cloudflare.InvalidRequest", "GET " + path + " has more than " + MAX_PAGES + " pages")
  }

  return {
    account,
    via,
    // The path of something that belongs to the instance's account.
    inAccount: (path) => "/accounts/" + account + path,
    send,
    envelope,
    request,
    list,
  }
}
