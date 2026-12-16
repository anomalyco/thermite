// XML, as far as AWS's XML answers need it: elements, text, entities and CDATA. S3, Route 53, CloudFront and EC2
// answer in XML (the query services answer in JSON when asked, lib/client.js). Nothing here is a general XML
// library: namespaces are dropped, attributes are kept apart, and a document is read into plain objects.

const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" }

export function unescapeXml(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, name) => {
    if (name.startsWith("#")) {
      const cp = name.startsWith("#x") ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole
    }
    return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole
  })
}

// Text as the content of an element.
export const buildXmlRaw = (text) => escapeXml(text)

export function escapeXml(text) {
  return String(text).replace(/[<>&"']/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "\"": "&quot;", "'": "&apos;" })[char])
}

// A document as a tree: { name, attributes, children: [node], text }.
export function parseXml(text) {
  const root = { name: "#document", attributes: {}, children: [], text: "" }
  const stack = [root]
  let at = 0
  while (at < text.length) {
    const open = text.indexOf("<", at)
    const chunk = open < 0 ? text.slice(at) : text.slice(at, open)
    if (chunk.trim() !== "") stack[stack.length - 1].text += unescapeXml(chunk)
    if (open < 0) break
    if (text.startsWith("<?", open)) {
      const end = text.indexOf("?>", open + 2)
      if (end < 0) throw new Error("the XML ends inside a processing instruction")
      at = end + 2
      continue
    }
    if (text.startsWith("<!--", open)) {
      const end = text.indexOf("-->", open + 4)
      if (end < 0) throw new Error("the XML ends inside a comment")
      at = end + 3
      continue
    }
    if (text.startsWith("<![CDATA[", open)) {
      const end = text.indexOf("]]>", open + 9)
      if (end < 0) throw new Error("the XML ends inside a CDATA section")
      stack[stack.length - 1].text += text.slice(open + 9, end)
      at = end + 3
      continue
    }
    if (text.startsWith("<!", open)) {
      const end = text.indexOf(">", open + 2)
      if (end < 0) throw new Error("the XML ends inside a declaration")
      at = end + 1
      continue
    }
    const close = text.indexOf(">", open)
    if (close < 0) throw new Error("the XML ends inside a tag")
    const inner = text.slice(open + 1, close)
    at = close + 1
    if (inner.startsWith("/")) {
      if (stack.length > 1) stack.pop()
      continue
    }
    const selfClosing = inner.endsWith("/")
    const body = selfClosing ? inner.slice(0, -1) : inner
    const space = body.search(/\s/)
    const qualified = space < 0 ? body : body.slice(0, space)
    const name = qualified.includes(":") ? qualified.slice(qualified.indexOf(":") + 1) : qualified
    const attributes = {}
    for (const match of (space < 0 ? "" : body.slice(space)).matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      attributes[match[1]] = unescapeXml(match[3] ?? match[4] ?? "")
    }
    const node = { name, attributes, children: [], text: "" }
    stack[stack.length - 1].children.push(node)
    if (!selfClosing) stack.push(node)
  }
  return root.children[0] ?? null
}

// A node as a plain value: text for a leaf, an object for an element with children, an element named more than
// once under one parent a list. "lists" names elements that are always lists, even of one, as "member" and "item".
export function plainOf(node, lists = ["member", "item"]) {
  if (node === null) return null
  if (node.children.length === 0) return node.text
  const out = {}
  for (const child of node.children) {
    const value = plainOf(child, lists)
    if (out[child.name] === undefined) out[child.name] = lists.includes(child.name) ? [value] : value
    else if (Array.isArray(out[child.name]) && (lists.includes(child.name) || out[child.name].__many)) out[child.name].push(value)
    else {
      const many = [out[child.name], value]
      Object.defineProperty(many, "__many", { value: true, enumerable: false })
      out[child.name] = many
    }
  }
  return out
}

// The children of a node named so, at any path of names: find(node, "Contents") gives every <Contents>.
export function children(node, name) {
  return node === null ? [] : node.children.filter((child) => child.name === name)
}

export function child(node, name) {
  return children(node, name)[0] ?? null
}

export function textOf(node, name) {
  const found = child(node, name)
  return found === null ? null : found.text
}

// A list of items as AWS writes one in a query answer: <set><item>...</item></set>, the items as plain values.
export function items(node) {
  if (node === null) return []
  return node.children.map((item) => plainOf(item))
}

// An element and its children, from a plain object: { Name: { Child: "text", List: [ ... ] } }. A list repeats its
// element; a value of null or undefined is left out.
export function buildXml(name, value, xmlns) {
  const attributes = xmlns === undefined ? "" : " xmlns=\"" + xmlns + "\""
  if (value === null || value === undefined) return ""
  if (Array.isArray(value)) return value.map((item) => buildXml(name, item)).join("")
  if (typeof value !== "object") return "<" + name + attributes + ">" + escapeXml(value) + "</" + name + ">"
  let inner = ""
  for (const [key, item] of Object.entries(value)) inner += buildXml(key, item)
  return "<" + name + attributes + ">" + inner + "</" + name + ">"
}
