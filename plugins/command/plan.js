// What the schema can't say about a command: it has a program to run.

function refuse(message, fix) {
  return { refuse: { message, fix } }
}

export function plan({ props }) {
  for (const name of ["run", "destroy"]) {
    if (Array.isArray(props[name]) && props[name].length === 0) {
      return refuse(name + " is an empty list, and a command is a program and its arguments", "write " + name + " as [\"program\", \"argument\", ...]")
    }
  }
  return {}
}
