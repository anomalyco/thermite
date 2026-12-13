// What the schema can't say about a file: a mode is an octal string.

export function plan({ props }) {
  if (typeof props.mode === "string" && !/^[0-7]{3,4}$/.test(props.mode)) {
    return {
      refuse: {
        message: "mode is \"" + props.mode + "\", and a file mode is three or four octal digits",
        fix: "write the mode as a string such as \"0644\" or \"0600\"",
      },
    }
  }
  return {}
}
