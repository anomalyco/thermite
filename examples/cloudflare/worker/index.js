// The Worker: a small notes app. A note is an object in the R2 bucket bound as NOTES, and every visit to / is
// counted in the KV namespace bound as VISITS.

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === "/") {
      const visits = Number((await env.VISITS.get("visits")) ?? 0) + 1
      await env.VISITS.put("visits", String(visits))
      return Response.json({ greeting: env.GREETING, visits })
    }
    const note = /^\/notes\/([\w.-]+)$/.exec(url.pathname)
    if (note === null) return new Response("not found\n", { status: 404 })
    if (request.method === "PUT") {
      await env.NOTES.put(note[1], request.body)
      return new Response("saved\n", { status: 201 })
    }
    if (request.method === "DELETE") {
      await env.NOTES.delete(note[1])
      return new Response(null, { status: 204 })
    }
    const found = await env.NOTES.get(note[1])
    return found === null ? new Response("no such note\n", { status: 404 }) : new Response(found.body)
  },
}
