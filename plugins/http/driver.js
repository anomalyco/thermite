// The http plugin's driver: a request that is made as part of a deploy, and reads of what a URL answers.
//
// http.Request is an effect: it is sent when its resource is created and again whenever a prop changes ("triggers"
// exists to force that), never on a deploy that changes nothing, and never during a plan. A request a crash
// interrupted is sent again on the next apply (D28): nobody knows whether it arrived. So it has to be safe to send
// twice.
//
// http.get and http.find are reads: a GET at plan, whose answer the plan pins.

// What is kept of a response's body: an effect's outputs live in state.
const MAX_BODY = 1024 * 1024

// A failure the type declares: an error with a tag.
function typed(tag, message) {
  return Object.assign(new Error(message), { tag })
}

const has = (headers, name) => Object.keys(headers).some((header) => header.toLowerCase() === name)

// The start of what a server said, for the message of a failure.
function said(body) {
  const text = body.trim()
  return text === "" ? "" : ": " + (text.length > 500 ? text.slice(0, 500) + "..." : text)
}

// One exchange: what was answered, whatever it was. A URL, a header or a body may hold a secret handle: the host
// puts the bytes in as the request leaves the process, written the way the text around them takes them.
async function exchange(request, config) {
  const headers = { ...(request.headers ?? {}) }
  // The instance's token goes with every request that doesn't say who it is from itself.
  if (config.token !== undefined && !has(headers, "authorization")) headers.authorization = "Bearer " + config.token
  let body = request.body
  if (request.json !== undefined) {
    body = JSON.stringify(request.json)
    if (!has(headers, "content-type")) headers["content-type"] = "application/json"
  }
  const method = request.method ?? (body === undefined ? "GET" : "POST")
  let response
  try {
    const signal = request.timeoutMs === undefined ? undefined : AbortSignal.timeout(request.timeoutMs)
    response = await fetch(request.url, { method, headers, body, signal })
  } catch (error) {
    if (error.name === "TimeoutError") throw typed("http.TimedOut", method + " " + request.url + " got no answer in " + request.timeoutMs + " ms")
    if (error instanceof TypeError) throw typed("http.Unreachable", method + " " + request.url + " got no answer: " + error.message)
    throw error
  }
  const text = await response.text()
  return {
    method,
    status: response.status,
    headers: Object.fromEntries([...response.headers]),
    body: text.length > MAX_BODY ? text.slice(0, MAX_BODY) : text,
  }
}

// An exchange whose answer has to be the one the request expects: the status it names, or any 2xx.
async function send(request, config) {
  const { method, ...answer } = await exchange(request, config)
  const wanted = (request.expect ?? {}).status
  const fine = wanted === undefined ? answer.status >= 200 && answer.status <= 299 : [].concat(wanted).includes(answer.status)
  if (!fine) {
    const expected = wanted === undefined ? "" : ", and " + [].concat(wanted).join(" or ") + " was expected"
    throw typed("http.Failed", method + " " + request.url + " answered " + answer.status + expected + said(answer.body))
  }
  return answer
}

export async function apply({ props, config }) {
  return { outputs: await send(props, config) }
}

// A request leaves nothing the engine could read back: what the row holds is what there is. Without a row, for an
// adoption, there is nothing to take over.
export async function read({ row }) {
  if (row === undefined) return null
  return { props: row.inputs, outputs: row.outputs }
}

// Deleting a request sends its "destroy" request, when it has one.
export async function destroy({ row, config }) {
  if (row.inputs.destroy !== undefined) await send(row.inputs.destroy, config)
}

// A read: what a GET of the URL answers, with its body as JSON when it is JSON. Nothing there (404) is null, which
// "find" hands to the program and "get" makes an error. Any other answer than a 2xx is the read's failure.
export async function get({ args, config }) {
  const { method, ...answer } = await exchange({ url: args.url, headers: args.headers, method: "GET" }, config)
  if (answer.status === 404) return null
  if (answer.status < 200 || answer.status > 299) {
    throw typed("http.Failed", method + " " + args.url + " answered " + answer.status + said(answer.body))
  }
  let json = null
  if ((answer.headers["content-type"] ?? "").toLowerCase().includes("json")) {
    try {
      json = JSON.parse(answer.body)
    } catch (error) {
      throw typed("http.Failed", method + " " + args.url + " says it answers with JSON, and its body is not: " + error.message)
    }
  }
  return { ...answer, json }
}

export const find = get
