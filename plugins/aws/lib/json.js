// JSON text the plugin sends, with the secret handles in it written so that the host escapes their bytes once for
// every JSON string they stand inside.
//
// A driver holds a secret as a token of text (crates/thermite-engine/src/handles.rs): "__s", the run's tag, a number,
// one "j" for every JSON string the handle stands inside, "__". The host reveals the bytes where the request leaves
// the process and escapes them once per "j". AWS's JSON protocols send "application/x-amz-json-1.x", which the
// standard library writes handles into as they are, so the plugin says itself how deep each handle stands: a string
// of a JSON body is one string deep, a string of Cloud Control's DesiredState two. Doing it here, and not in the host,
// also makes what the request is signed over (crypto.subtle.digest, which reveals the same way) what is sent. A
// restJson1 body is application/json, which the library reads and escapes a handle in itself, as the string it stands
// in takes it: lib/smithy.js writes it without this.

const TOKEN = /__s[0-9a-f]{12}_\d+j*__/g

// Text that is about to stand inside one more JSON string.
export const nested = (text) => (typeof text === "string" ? text.replace(TOKEN, (token) => token.slice(0, -2) + "j__") : text)

// JSON.stringify, with every handle in a string one string deeper.
export function jsonText(value) {
  return JSON.stringify(value, (key, item) => (typeof item === "string" ? nested(item) : item))
}

// Whether text holds a handle.
export const holdsSecret = (text) => typeof text === "string" && new RegExp(TOKEN.source).test(text)
