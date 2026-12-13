// Copied into each project as box/driver.js. The files in out/ are the live API.
const file = name => "out/" + name + ".json"

async function note(call) {
  const path = "out/calls.json"
  const calls = await fs.stat(path) === null ? [] : JSON.parse(await fs.read(path, "utf8"))
  calls.push(call)
  await fs.write(path, JSON.stringify(calls))
}

export async function apply({ op, physical, props, prior, nonce, recovering }) {
  const name = props.name ?? physical
  await note({ op, name, nonce, recovering })
  const before = await read({ physical: name })
  if (before && recovering && op === "create") {
    // The retry must actually get the longer timeout, not just store the option.
    await time.sleep(500)
    return before
  }
  const outputs = {
    id: name,
    label: prior?.outputs.label ?? "label of " + name,
    stamp: before?.outputs.stamp ?? "made",
  }
  await fs.write(file(name), JSON.stringify({ props, outputs }))
  // The create has landed but the caller hasn't received its result yet.
  if (await fs.stat("out/delay") !== null) await time.sleep(1000)
  return { physical: name, outputs }
}

export async function read({ physical }) {
  if (await fs.stat(file(physical)) === null) return null
  const { props, outputs } = JSON.parse(await fs.read(file(physical), "utf8"))
  delete props.code
  return { physical, props, outputs }
}

export async function destroy({ physical }) {
  await note({ op: "destroy", name: physical })
  await fs.remove(file(physical))
}
