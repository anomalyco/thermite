// What the schemas can't say about a random value: which props make no sense. The plan reports a refusal as
// E_PLUGIN_REFUSED, with the message and the fix (D29).
//
// plan() runs in every pass, also during an apply. A prop that isn't known at plan is checked in the pass that
// knows it, before the driver is called.

import { alphabetOf } from "./lib/alphabet.js"

const whole = (value) => typeof value === "number" && Number.isInteger(value)
// A marker stands where a value isn't known yet. Only what is known is checked.
const known = (value) => value === undefined || value === null || typeof value !== "object"

function refuse(message, fix) {
  return { refuse: { message, fix } }
}

export function plan({ type, props }) {
  if (type === "random.Id" && known(props.byteLength)) {
    if (!whole(props.byteLength) || props.byteLength < 1 || props.byteLength > 1024) {
      return refuse("byteLength is " + props.byteLength + ", and an ID has 1 to 1024 random bytes", "set byteLength to a whole number from 1 to 1024")
    }
  }
  if (type === "random.String" || type === "random.Password") {
    if (known(props.length) && (!whole(props.length) || props.length < 1 || props.length > 4096)) {
      return refuse("length is " + props.length + ", and a random string has 1 to 4096 characters", "set length to a whole number from 1 to 4096")
    }
    const classes = [props.upper, props.lower, props.numeric, props.special, props.overrideSpecial]
    if (classes.every(known) && alphabetOf(props).length === 0) {
      return refuse("every character class is off, so there is nothing to draw from", "leave at least one of upper, lower, numeric and special on")
    }
  }
  if (type === "random.Integer" && known(props.min) && known(props.max)) {
    if (!whole(props.min) || !whole(props.max) || props.min > props.max) {
      return refuse("min is " + props.min + " and max is " + props.max + ": the range is empty or not whole numbers", "set min and max to whole numbers with min <= max")
    }
    if (props.max - props.min >= 2 ** 48) {
      return refuse("the range from min to max holds more than 2^48 numbers", "narrow the range")
    }
  }
  return {}
}
