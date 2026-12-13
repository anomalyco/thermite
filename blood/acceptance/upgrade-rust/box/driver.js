async function send(method, name, config) {
  const r = await fetch(env.get("BOX_URL") + "/" + name, { method, headers: { "x-sample": config.sample } })
  if (!r.ok) throw new Error("unexpected status " + r.status)
}
export async function apply({ props, config }) {
  await send("PUT", props.name, config)
  return { physical: props.name, outputs: { id: props.name } }
}
export async function read({ row, physical, config }) {
  await send("GET", physical, config)
  return { props: row.inputs, outputs: row.outputs }
}
export async function destroy({ physical, config }) {
  await send("DELETE", physical, config)
}
