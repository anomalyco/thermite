// The function: what the bucket holds under KEY, as text. The AWS SDK for JavaScript is part of Lambda's Node.js
// runtime.
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3"

const s3 = new S3Client({})

export const handler = async () => {
  const object = await s3.send(new GetObjectCommand({ Bucket: process.env.BUCKET, Key: process.env.KEY }))
  return { statusCode: 200, headers: { "content-type": "text/plain" }, body: await object.Body.transformToString() }
}
