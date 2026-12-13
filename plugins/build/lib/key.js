// What a build is known by before it runs: its key and where its output goes. Pure, so that plan.js can import it.

import { sha256 } from "./sha256.js"

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

// A value as text, with the keys of every object in order. An asset is its content hash and a secret its
// fingerprint, so the text changes when what they stand for does and never holds a secret. Null when a part of the
// value isn't known yet: a value that is known after apply, or a secret that doesn't exist yet.
function canonical(value) {
  if (Array.isArray(value)) {
    const parts = value.map(canonical)
    return parts.includes(null) ? null : "[" + parts.join(",") + "]"
  }
  if (!plain(value)) return JSON.stringify(value ?? null)
  if (value.$pending !== undefined) return null
  if (value.$secret !== undefined) return typeof value.fingerprint === "string" ? JSON.stringify("secret " + value.fingerprint + " " + (value.json ?? 0)) : null
  if (value.$join !== undefined) return canonical(value.$join)
  if (value.$asset !== undefined) return JSON.stringify("asset " + value.hash)
  const parts = []
  for (const name of Object.keys(value).sort()) {
    if (value[name] === undefined) continue
    const inner = canonical(value[name])
    if (inner === null) return null
    parts.push(JSON.stringify(name) + ":" + inner)
  }
  return "{" + parts.join(",") + "}"
}

// The key of a build: a digest of everything the program says it is made from. Two builds with one key make the
// same output, so the second doesn't have to run. What the build inherits from the machine's environment is not in
// it: a plan doesn't read the machine. Null while something the key is made from isn't known.
export function keyOf(props) {
  const text = canonical({
    command: props.command,
    cwd: props.cwd ?? ".",
    env: props.env ?? {},
    inherit: props.inherit ?? [],
    inputs: props.inputs ?? null,
    output: props.output,
  })
  return text === null ? null : "sha256:" + sha256(text)
}

// Where the build's output is, from the stack's directory: "output" is a path from "cwd". Null while either isn't
// known.
export function pathOf(props) {
  const cwd = props.cwd ?? "."
  if (typeof props.output !== "string" || typeof cwd !== "string") return null
  const from = props.output.startsWith("/") ? props.output : cwd + "/" + props.output
  const parts = []
  for (const part of from.split("/")) {
    if (part === "" || part === ".") continue
    if (part === ".." && parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop()
    else parts.push(part)
  }
  return (from.startsWith("/") ? "/" : "") + (parts.length === 0 && !from.startsWith("/") ? "." : parts.join("/"))
}
