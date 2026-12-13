// The random plugin's driver. A random value is made once, when its resource is created, and kept in state: it
// changes only when a prop changes, which replaces the resource. There is nothing outside state to talk to.

import { alphabetOf } from "./lib/alphabet.js"

// A whole number from 0 to below "count", every one as likely as any other: a draw that would favour the low
// numbers is drawn again.
function below(count) {
  const span = 2 ** 48
  const fair = span - (span % count)
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(6))
    let drawn = 0
    for (const byte of bytes) drawn = drawn * 256 + byte
    if (drawn < fair) return drawn % count
  }
}

function text(length, alphabet) {
  let out = ""
  for (let index = 0; index < length; index++) out += alphabet[below(alphabet.length)]
  return out
}

function make(type, props) {
  switch (type) {
    case "random.Id": {
      const bytes = crypto.getRandomValues(new Uint8Array(props.byteLength))
      const prefix = props.prefix ?? ""
      const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")
      const base64url = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
      return { hex: prefix + hex, base64url: prefix + base64url }
    }
    case "random.String":
      return { result: text(props.length, alphabetOf(props)) }
    case "random.Password":
      // The host draws the characters and hands back a secret handle: the password never enters this VM.
      return { result: crypto.randomSecret(props.length, alphabetOf(props)) }
    case "random.Uuid":
      return { result: crypto.randomUUID() }
    case "random.Integer":
      return { result: props.min + below(props.max - props.min + 1) }
    default:
      throw new Error("the random plugin has no type " + type)
  }
}

export async function apply({ type, op, props, prior }) {
  // Every prop replaces, so an update never reaches here with a new value to make. If one does, the value stays.
  if (op === "update" && prior !== null) return { outputs: prior.outputs }
  return { outputs: make(type, props) }
}

// The value lives in state and nowhere else, so what is live is what the row holds: it never drifts. Without a row,
// for an adoption, there is nothing anywhere to take over.
export async function read({ row }) {
  if (row === undefined) return null
  return { props: row.inputs, outputs: row.outputs }
}

export async function destroy() {}
