import assert from "node:assert/strict"
import test from "node:test"
import { Backend, bucket, credentials, verify } from "./backend-fake.mjs"

test("SigV4: fixed independently signed list request; body, scope, token and query are bound", () => {
  const url = new URL(`http://127.0.0.1:1234/${bucket}/?prefix=prefix%2F&list-type=2`)
  const headers = {
    host: url.host,
    "x-amz-date": "20261212T120000Z",
    "x-amz-security-token": credentials.AWS_SESSION_TOKEN,
    "x-amz-content-sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    authorization: "AWS4-HMAC-SHA256 Credential=THERMITEFAKEACCESS/20261212/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-date;x-amz-security-token, Signature=15b770a03b11171c789205aa74f6f3b9bfbe94dbf4c39c79f3927dc1f6c8fd66",
  }
  verify("s3", "GET", url, headers, "")
  assert.throws(() => verify("s3", "GET", url, headers, "new"))
  assert.throws(() => verify("kms", "GET", url, headers, ""))
  assert.throws(() => verify("s3", "GET", url, { ...headers, "x-amz-security-token": "" }, ""))
  url.searchParams.set("prefix", "other/")
  assert.throws(() => verify("s3", "GET", url, headers, ""))
})

test("S3: two readers, one winner, conditional delete, filtered XML listing and denial", () => {
  const fake = new Backend()
  const key = "prefix/a & b"
  const request = (method, headers = {}, value = "", path = key) =>
    fake.s3(method, new URL(`http://localhost/${bucket}/${path}`), headers, Buffer.from(value))
  assert.equal(request("GET").status, 404)
  const create = { "if-none-match": "*" }
  const { etag } = request("PUT", create, "first")
  assert.match(etag, /^"[0-9a-f]+"$/)
  assert.equal(request("PUT", create, "second").status, 412)
  assert.equal(request("GET").etag, etag)
  const stale = { "if-match": etag }
  const winner = request("PUT", stale, "winner")
  assert.equal(winner.status, 200)
  assert.equal(request("PUT", stale, "loser").status, 412)
  assert.equal(request("DELETE", stale).status, 412)
  assert.equal(request("GET").body.toString(), "winner")
  request("PUT", create, "x", "other/item")
  const list = request("GET", {}, "", "?list-type=2&prefix=prefix%2F")
  assert.match(list.body, /<Key>prefix\/a &amp; b<\/Key>/)
  assert.doesNotMatch(list.body, /other/)
  assert.equal(request("DELETE", { "if-match": winner.etag }).status, 204)
  assert.equal(request("GET").status, 404)
  fake.denyS3 = true
  assert.equal(request("GET").status, 403)
})

test("KMS: wrapping binds the exact context, rejects unknown blobs and respects revocation", () => {
  const fake = new Backend()
  const EncryptionContext = { project: "prj_test", stage: "dev" }
  const { CiphertextBlob, Plaintext } = fake.kms("TrentService.GenerateDataKey", {
    EncryptionContext, KeyId: "alias/thermite", KeySpec: "AES_256",
  }).body
  assert.equal(Buffer.from(Plaintext, "base64").length, 32)
  const open = (context, blob = CiphertextBlob) =>
    fake.kms("TrentService.Decrypt", { EncryptionContext: context, CiphertextBlob: blob }).body
  assert.equal(open({ stage: "dev", project: "prj_test" }).Plaintext, Plaintext)
  assert.equal(open({ ...EncryptionContext, stage: "prod" }).__type, "InvalidCiphertextException")
  assert.equal(open(EncryptionContext, "unknown").__type, "InvalidCiphertextException")
  fake.denyDecrypt = true
  assert.equal(open(EncryptionContext).__type, "AccessDeniedException")
})

test("loopback rejects unsigned traffic before accessing the object store", async t => {
  const fake = new Backend()
  const origin = await fake.listen(t, "s3")
  const response = await fetch(`${origin}/${bucket}/item`, { method: "PUT", body: "unsigned" })
  assert.equal(response.status, 403)
  await response.text()
  assert.match(fake.errors[0].message, /Authorization/)
  assert.equal(fake.objects.size, 0)
})