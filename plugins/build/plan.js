// What the schema can't say about a build: it has a program to run, and what it is known by before it runs. The
// key and the path of the output are known at plan when everything they are made from is: a build whose key didn't
// change is not a change.

import { keyOf, pathOf } from "./lib/key.js"

function refuse(message, fix) {
  return { refuse: { message, fix } }
}

export function plan({ props }) {
  if (Array.isArray(props.command) && props.command.length === 0) {
    return refuse("command is an empty list, and a build is a program and its arguments", "write command as [\"program\", \"argument\", ...]")
  }
  if (props.output === "") return refuse("output is empty, and a build has a file or a directory it makes", "write the path of what the build makes, from its cwd")
  const outputs = {}
  const key = keyOf(props)
  if (key !== null) outputs.key = key
  const path = pathOf(props)
  if (path !== null) outputs.path = path
  return { outputs }
}
