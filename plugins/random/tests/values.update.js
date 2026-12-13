// The program of values.js after an edit: every prop of a random value replaces it, so each one that changed is a
// new value, and the rest keep theirs.

const random = thermite.plugin("./plugins/random", {})

const id = random.Id("id", { byteLength: 16, prefix: "t-" })
const text = random.String("text", { length: 12, special: false })
random.Password("password", { length: 32, overrideSpecial: "-_" })
random.Uuid("uuid", { keepers: { rotated: 2 } })
const roll = random.Integer("roll", { min: 1, max: 20 })

return { id: id.hex, text: text.result, roll: roll.result }
