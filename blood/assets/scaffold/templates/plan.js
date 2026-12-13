// plan(): pure, with no standard library, and run for every declaration of a type whose data says "plan": true
// (types.json). The schemas say what a declaration is made of, and the engine checks that. What they can't say goes
// here: a prop that excludes another, a value the API would refuse or quietly change, an output that is known before
// the resource exists, and for a replace, whether the old resource has to go first.
//
// Written by "thermite plugin new" as a place to start: it says nothing yet, and no type calls it.

export function plan({ type, prior, props }) {
  // return { refuse: { message: "...", fix: "..." } }      the change is refused, with what to do instead
  // return { outputs: { name: props.name } }               an output that is known now
  // return { order: "destroy-first" }                      for this replace the old resource goes first
  return {}
}
