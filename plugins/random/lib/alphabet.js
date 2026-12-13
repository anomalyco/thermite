// The characters a random string or password is drawn from, by the classes its props turn on. Every class is on
// unless the props say otherwise, as in Terraform's and Pulumi's random providers.

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
const LOWER = "abcdefghijklmnopqrstuvwxyz"
const NUMERIC = "0123456789"
const SPECIAL = "!@#$%&*()-_=+[]{}<>:?"

export function alphabetOf(props) {
  let alphabet = ""
  if (props.upper !== false) alphabet += UPPER
  if (props.lower !== false) alphabet += LOWER
  if (props.numeric !== false) alphabet += NUMERIC
  if (props.special !== false) alphabet += props.overrideSpecial ?? SPECIAL
  // A character that is in the alphabet twice would be drawn twice as often.
  return [...new Set(alphabet)].join("")
}
