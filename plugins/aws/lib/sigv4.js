// AWS Signature Version 4, in JavaScript over the standard library's crypto.subtle (docs: "Create a signed AWS API
// request", https://docs.aws.amazon.com/IAM/latest/UserGuide/create-signed-request.html). The binary knows nothing of
// it: this file is all of it.
//
// The secret access key is a handle, and so is every key of the chain made from it (kDate, kRegion, kService,
// kSigning): importKey takes a handle as key material, and what crypto makes from a secret stays in the host, so
// neither the secret nor the signing key derived from it ever enters this VM. Three values made from a secret are let
// in, each with seal: false where it is made, as the request sends them or signs over them: the payload's hash (S3
// sends it in a header, and a body that holds a secret makes it one), the canonical request's hash (the session
// token's header makes it one) and the request's signature.
//
// What is hashed is what is sent. The payload's hash takes the body's content type, so a handle in the body is hashed
// as fetch writes it into a body of that type: escaped inside a string of an application/json body, encoded in a form,
// as its bytes in anything else, each after the escaping its token asks for (lib/json.js). A handle in a header is its
// bytes in both. One in the URL's query is hashed as its bytes, where fetch percent-encodes it.

const ALGORITHM = "AWS4-HMAC-SHA256"
const encoder = new TextEncoder()

export function hex(buffer) {
  const bytes = new Uint8Array(buffer)
  let out = ""
  for (let at = 0; at < bytes.length; at++) out += (bytes[at] < 16 ? "0" : "") + bytes[at].toString(16)
  return out
}

// A SHA-256 digest that is sent, as hex: let into the VM even when what it hashes holds a secret. "contentType" is the
// type of the body it hashes, when it hashes one.
export async function sha256(data, contentType) {
  const algorithm = contentType === undefined ? { name: "SHA-256", seal: false } : { name: "SHA-256", contentType, seal: false }
  return hex(await crypto.subtle.digest(algorithm, typeof data === "string" ? encoder.encode(data) : data))
}

// The digest of an empty body, which most requests have.
export const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

// RFC 3986 percent-encoding: everything but letters, digits and -._~. "/" is kept where the caller says.
export function uriEncode(text, keepSlash = false) {
  let out = ""
  for (const byte of encoder.encode(String(text))) {
    const char = String.fromCharCode(byte)
    if (/[A-Za-z0-9\-._~]/.test(char) || (keepSlash && char === "/")) out += char
    else out += "%" + (byte < 16 ? "0" : "") + byte.toString(16).toUpperCase()
  }
  return out
}

// The time of a request: 20261211T033821Z and 20261211.
export function stamp(now = Date.now()) {
  const iso = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
  return { amzDate: iso, date: iso.slice(0, 8) }
}

async function hmacKey(material) {
  return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
}

// One link of the chain: its signature stays in the host as a handle, also when the program gave the secret access key
// as text and not as a handle.
async function link(material, data) {
  return crypto.subtle.sign({ name: "HMAC", seal: true }, await hmacKey(material), encoder.encode(data))
}

// The signing key of a day, a region and a service, as a handle.
async function signingKey(secret, date, region, service) {
  const kDate = await link("AWS4" + secret, date)
  const kRegion = await link(kDate, region)
  const kService = await link(kRegion, service)
  return link(kService, "aws4_request")
}

// A path as the canonical request has it. Every service but S3 normalizes the path and encodes each segment again;
// S3 takes the path as it is sent.
function canonicalPath(pathname, service) {
  if (service === "s3") return pathname === "" ? "/" : pathname
  const segments = []
  for (const segment of pathname.split("/")) {
    if (segment === "" || segment === ".") continue
    if (segment === "..") segments.pop()
    else segments.push(segment)
  }
  const normalized = "/" + segments.join("/") + (pathname.endsWith("/") && segments.length > 0 ? "/" : "")
  return normalized.split("/").map((segment) => uriEncode(decodeURIComponentSafe(segment))).map((segment) => uriEncode(segment)).join("/")
}

function decodeURIComponentSafe(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function canonicalQuery(searchParams) {
  const pairs = []
  for (const [name, value] of searchParams) pairs.push([uriEncode(name), uriEncode(value)])
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
  return pairs.map(([name, value]) => name + "=" + value).join("&")
}

// Signs a request. "request" is { method, url, headers, body } with headers in lower case and the body as text or
// bytes; "credentials" is { accessKeyId, secretAccessKey, sessionToken }, the last two handles or text. Resolves
// with the headers to send: the request's, with host, x-amz-date, the session token, the payload's digest where
// the service wants it, and authorization.
export async function sign(request, credentials, { region, service, now, unsignedPayload = false }) {
  const url = new URL(request.url)
  const { amzDate, date } = stamp(now)
  const headers = { ...request.headers }
  headers.host = url.host
  headers["x-amz-date"] = amzDate
  if (credentials.sessionToken !== undefined && credentials.sessionToken !== null && credentials.sessionToken !== "") {
    headers["x-amz-security-token"] = credentials.sessionToken
  }
  const body = request.body ?? ""
  const payload = unsignedPayload ? "UNSIGNED-PAYLOAD" : body === "" ? EMPTY_SHA256 : await sha256(body, headers["content-type"])
  if (service === "s3") headers["x-amz-content-sha256"] = payload
  const names = Object.keys(headers).map((name) => name.toLowerCase()).sort()
  const canonicalHeaders = names.map((name) => name + ":" + String(headers[name]).trim().replace(/\s+/g, " ") + "\n").join("")
  const signedHeaders = names.join(";")
  const canonical = [request.method, canonicalPath(url.pathname, service), canonicalQuery(url.searchParams), canonicalHeaders, signedHeaders, payload].join("\n")
  const scope = date + "/" + region + "/" + service + "/aws4_request"
  const toSign = [ALGORITHM, amzDate, scope, await sha256(canonical)].join("\n")
  const key = await hmacKey(await signingKey(credentials.secretAccessKey, date, region, service))
  const signature = hex(await crypto.subtle.sign({ name: "HMAC", seal: false }, key, encoder.encode(toSign)))
  headers.authorization = ALGORITHM + " Credential=" + credentials.accessKeyId + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature
  return headers
}
