// plan(): pure, and run for every declaration in every pass, also during an apply. It says what the schemas can't:
// which declarations GitHub would refuse or quietly change, as a refusal with a fix (E_PLUGIN_REFUSED, D29), and
// which outputs are known before anything is done.
//
// A prop that isn't known yet is a marker here. Only what is known is checked: the rest is checked in the pass of
// the apply that knows it, before the driver is called.

import { equal, plain } from "./lib/shape.js"

// The largest file the API gives back with its content, in bytes.
const MAX_FILE = 1_000_000

const refuse = (message, fix) => ({ refuse: { message, fix } })
const text = (value) => typeof value === "string"
// A value that isn't known yet is a marker, { $pending }.
const known = (value) => !plain(value) || value.$pending === undefined

// The outputs of a repository that hold its name.
const NAMED = ["name", "fullName", "htmlUrl", "cloneUrl", "sshUrl"]

// What a repository is called and where it is: known for one that exists and keeps its name. One that is made, or
// renamed, has them when that is done, and not before: what is in a repository takes its name, and so waits for
// it.
function named(prior, props) {
  const before = prior !== null && plain(prior.outputs) && text(prior.outputs.name) ? prior.outputs : null
  if (before === null || (props.name !== undefined && props.name !== before.name)) return {}
  return Object.fromEntries(NAMED.filter((output) => text(before[output])).map((output) => [output, before[output]]))
}

function repository({ prior, props }) {
  if (text(props.name) && !/^[A-Za-z0-9._-]{1,100}$/.test(props.name)) {
    return refuse(
      "\"" + props.name + "\" is not a name a repository can have: GitHub would make it another",
      "use up to 100 letters, digits, hyphens, underscores and dots",
    )
  }
  for (const topic of Array.isArray(props.topics) ? props.topics : []) {
    if (text(topic) && !/^[a-z0-9][a-z0-9-]{0,49}$/.test(topic)) {
      return refuse(
        "\"" + topic + "\" is not a topic a repository can have",
        "use up to 50 lower-case letters, digits and hyphens, beginning with a letter or a digit",
      )
    }
  }
  // Whether a repository begins with a commit is decided when it is made. A value that isn't known yet is checked
  // in the pass that knows it.
  if (prior !== null && known(props.autoInit) && !equal(prior.inputs.autoInit, props.autoInit)) {
    return refuse(
      "autoInit says how a repository is made, and this one exists",
      "leave autoInit as it was: " + JSON.stringify(prior.inputs.autoInit ?? null),
    )
  }
  return { outputs: named(prior, props) }
}

function label({ props }) {
  if (text(props.color) && !/^[0-9a-f]{6}$/.test(props.color)) {
    return refuse(
      "color is \"" + props.color + "\", and GitHub keeps a label's color as six hex digits in lower case, without a #",
      "write it as \"" + props.color.replace(/^#/, "").toLowerCase() + "\"",
    )
  }
  if (text(props.name) && props.name.trim() === "") return refuse("the label's name is empty", "write a name")
  return {}
}

function file({ props }) {
  if (text(props.path) && (props.path.startsWith("/") || props.path.endsWith("/") || props.path.split("/").includes(".."))) {
    return refuse("\"" + props.path + "\" is not the path of a file in a repository", "write the path from the repository's root, such as docs/index.md")
  }
  // A file this large is written, and then read back without its content: every refresh would call it changed.
  if (text(props.content) && new TextEncoder().encode(props.content).length > MAX_FILE) {
    return refuse("the content of " + (text(props.path) ? props.path : "the file") + " is larger than 1 MB, and this plugin can't read such a file back", "keep a file under 1 MB")
  }
  return {}
}

function variable({ props }) {
  if (text(props.name) && !/^[A-Z_][A-Z0-9_]*$/.test(props.name)) {
    return refuse(
      "\"" + props.name + "\" is not a variable's name as GitHub keeps it: capitals, digits and underscores, not beginning with a digit",
      "write it as \"" + props.name.toUpperCase().replace(/[^A-Z0-9_]/g, "_") + "\"",
    )
  }
  if (text(props.name) && props.name.startsWith("GITHUB_")) return refuse("a variable's name can't begin with GITHUB_: those are GitHub's own", "give it another name")
  return {}
}

const PLANS = {
  "github.Repository": repository,
  "github.Label": label,
  "github.File": file,
  "github.ActionsVariable": variable,
}

export function plan({ type, prior, props }) {
  const rule = PLANS[type]
  if (rule === undefined) return {}
  // A row that only holds the intent of a create that didn't finish is no resource yet.
  const before = prior !== null && plain(prior.inputs) ? prior : null
  return rule({ prior: before, props })
}
