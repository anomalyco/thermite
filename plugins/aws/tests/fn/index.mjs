// The function of the lambda cases: it answers with a greeting.
export const handler = async () => ({ statusCode: 200, headers: { "content-type": "text/plain" }, body: (process.env.GREETING ?? "hello") + " from thermite" })
