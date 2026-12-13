// The file's format: one NAME=value per line, sorted by name. Shared by plan.js and driver.js.

export const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

export function format(values) {
  return Object.keys(values).sort().map((name) => name + "=" + values[name] + "\n").join("")
}

export function parse(text) {
  const values = {}
  for (const line of text.split("\n")) {
    const at = line.indexOf("=")
    if (at > 0) values[line.slice(0, at)] = line.slice(at + 1)
  }
  return values
}
