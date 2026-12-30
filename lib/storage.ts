import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Signed links stop working after this many seconds (one hour). */
export const SIGNED_URL_TTL_SECONDS = 60 * 60;

function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

let client: S3Client | undefined;

/** One S3 client per server process, created the first time it is needed. */
function s3() {
  client ??= new S3Client({
    endpoint: requireEnv("S3_ENDPOINT"),
    region: requireEnv("S3_REGION"),
    credentials: {
      accessKeyId: requireEnv("S3_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY"),
    },
    // The bucket is addressed as endpoint/bucket/key, not bucket.endpoint/key.
    forcePathStyle: true,
    // Only send checksums when an operation requires them; S3-compatible stores may reject the defaults.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return client;
}

function bucket() {
  return requireEnv("S3_BUCKET");
}

/** Uploads a private file (objects get no public ACL, so only signed links can read them). Returns its key, which is what the database should store. */
export async function uploadFile(
  key: string,
  body: Buffer | Uint8Array | string,
  contentType: string,
): Promise<string> {
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
  return key;
}

/**
 * Makes a link to a private file that works for one hour. With `downloadAs`, the browser saves
 * the file under that name instead of opening it.
 */
export function getSignedFileUrl(key: string, { downloadAs }: { downloadAs?: string } = {}): Promise<string> {
  const disposition = downloadAs
    ? `attachment; filename="${downloadAs.replace(/[^\w.-]+/g, "-")}"; filename*=UTF-8''${encodeURIComponent(downloadAs)}`
    : undefined;
  return getSignedUrl(
    s3(),
    new GetObjectCommand({ Bucket: bucket(), Key: key, ResponseContentDisposition: disposition }),
    { expiresIn: SIGNED_URL_TTL_SECONDS },
  );
}

// A link with which the browser can upload one file straight to the bucket, for ten minutes.
export function getSignedUploadUrl(key: string, contentType: string): Promise<string> {
  return getSignedUrl(s3(), new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType }), {
    expiresIn: 10 * 60,
  });
}

// A file's first 12 bytes and its whole size, without downloading all of it.
export async function peekFile(key: string) {
  const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key, Range: "bytes=0-11" }));
  const start = await res.Body!.transformToByteArray();
  // The bucket answers with "bytes 0-11/52428800": the number after the slash is the size.
  return { start, size: Number(res.ContentRange?.split("/")[1]) };
}

/** Reads a private file as a stream, with its size when the bucket knows it. */
export async function getFileStream(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number | null }> {
  const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  if (!res.Body) throw new Error(`${key} has no content.`);
  return { body: res.Body.transformToWebStream() as ReadableStream<Uint8Array>, size: res.ContentLength ?? null };
}

/** Removes a file from the bucket. */
export async function deleteFile(key: string): Promise<void> {
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
