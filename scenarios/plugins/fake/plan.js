// The fake plugin's pure plan(): what the type data can't express. No host object, no I/O.

export function plan(input) {
  const rule = PLANS[input.type]
  return rule === undefined ? {} : rule(input)
}

function major(version) {
  return String(version).split(".")[0]
}

// A major engine version change is in place when the program allows the upgrade, and a replace otherwise.
function database({ prior, props }) {
  if (prior === null) return {}
  const before = prior.inputs.engineVersion
  const after = props.engineVersion
  if (typeof before !== "string" || typeof after !== "string" || major(before) === major(after)) return {}
  return props.allowMajorVersionUpgrade === true ? { action: "update" } : { replace: ["engineVersion"] }
}

const PLANS = {
  // A table without streams has no stream ARN, and the plan can say so.
  "fake.dynamodb.Table": ({ props }) => (props.streamEnabled === true || typeof props.streamEnabled === "object" ? {} : { outputs: { streamArn: null } }),
  "fake.rds.Cluster": database,
  "fake.rds.Instance": database,
  "fake.rds.ClusterFromSnapshot": database,
  // A Durable Object class that held data can't be deleted: it is retired or renamed, never dropped. The plan
  // reports the refusal as E_PLUGIN_REFUSED, with this message and this fix (D29).
  "fake.workers.DurableNamespace": ({ prior, props }) => {
    if (prior === null || !Array.isArray(props.classes)) return {}
    const now = props.classes.map((entry) => entry.name)
    const dropped = (prior.inputs.classes ?? []).filter((entry) => entry.state !== "retired" && !now.includes(entry.name))
    if (dropped.length === 0) return {}
    return {
      refuse: {
        message: "the class " + dropped[0].name + " holds data and was removed from the list. Deleting a class deletes its data",
        fix: "keep the class and mark it { state: \"retired\" }, or rename it with renamedTo. Deploy that, then remove it in a later deploy",
      },
    }
  },
}
