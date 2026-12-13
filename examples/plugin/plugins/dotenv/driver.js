// The driver: asynchronous JavaScript over the standard library (fs here; fetch, crypto, env, process and time are
// there too). The engine calls apply to create or update, read for refresh and adopt, and destroy to delete.

import { format, parse } from "./lib/format.js"

// A failure the type declares in its "errors": an error with a tag.
function typed(tag, message) {
  return Object.assign(new Error(message), { tag })
}

// A value of the program's may be a secret handle. The driver never holds the characters: the handle goes into the
// text like any string, and the host puts the bytes in as the file is written.
export async function apply({ props }) {
  await fs.write(props.path, format(props.values), { mode: 0o600 })
  return { physical: props.path, outputs: { path: props.path, keys: Object.keys(props.values).sort() } }
}

// What is there now, in the shape of the props, or null when the file is gone. Refresh compares it with what the
// program declared, value by value. It skips a value that holds a secret.
export async function read({ physical }) {
  if ((await fs.stat(physical)) === null) return null
  let text
  try {
    text = await fs.read(physical, "utf8")
  } catch (error) {
    throw typed("dotenv.Unreadable", error.message)
  }
  const values = parse(text)
  return { physical, props: { path: physical, values }, outputs: { path: physical, keys: Object.keys(values).sort() } }
}

export async function destroy({ physical }) {
  await fs.remove(physical)
}
