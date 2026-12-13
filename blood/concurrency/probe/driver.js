const base = env.get("PROBE_URL")

export async function apply({ props, recovering }) {
  const url = base + "/" + props.name
  if (recovering) {
    const live = await fetch(url)
    if (live.status === 200) return { physical: props.name, outputs: { id: await live.text() } }
  }
  const result = await fetch(url, { method: "POST", body: props.parent ?? "" })
  if (result.status !== 200) throw Object.assign(new Error("refused"), { tag: "probe.Refused" })
  return { physical: props.name, outputs: { id: await result.text() } }
}

export async function destroy({ row }) {
  await fetch(base + "/" + row.inputs.name, { method: "DELETE" })
}
