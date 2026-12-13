export async function getZone({ args }) {
  return args.host === "missing" ? null : { name: "east" }
}

// Only the "api" seed is applied. Its synthetic outputs live entirely in local state.
export async function apply({ props }) {
  return {
    physical: "api",
    outputs: { region: props.region, host: "api.example.test", ready: true, replicas: 2, routes: ["/health"] },
  }
}

export async function read({ row }) {
  if (!row) return null
  return { physical: row.physical, props: row.inputs, outputs: row.outputs }
}
