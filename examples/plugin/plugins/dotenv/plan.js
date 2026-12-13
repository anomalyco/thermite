// plan(): pure, and run for every declaration of a type whose data says "plan": true. It says what the schema
// can't. Here: a name that no shell would take as a variable is refused, with a fix (E_PLUGIN_REFUSED).

import { NAME } from "./lib/format.js"

export function plan({ props }) {
  for (const name of Object.keys(props.values ?? {})) {
    if (!NAME.test(name)) {
      return {
        refuse: {
          message: "\"" + name + "\" is not a name an environment variable can have",
          fix: "use letters, digits and _, and don't start with a digit",
        },
      }
    }
  }
  return {}
}
