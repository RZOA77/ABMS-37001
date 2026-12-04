// File storage behind one small interface (ARCHITECTURE §1: S3-compatible bucket, provider
// still TBC). Callers store a key in the database and never a path or URL. Until the bucket is
// chosen (decided 4 Dec 2026), development and tests use local disk or memory, and a deployed
// app refuses uploads with a clear message instead of losing files on an ephemeral disk.
//
// Keys are made here from random ids, never from a file name someone sent.
import '@tanstack/react-start/server-only'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { UserError } from './errors'

export type StoredFile = { bytes: Uint8Array; contentType: string }

export interface FileStore {
  /** Write once. A key that already exists is refused, so nothing is overwritten. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>
  /** The file, or null if there is no such key. */
  get(key: string): Promise<StoredFile | null>
}

const KEY = /^[a-z][a-z-]{0,40}\/[0-9a-f-]{36}\.[a-z]{2,4}$/

/** A fresh key in `folder`, such as `policy-versions/<uuid>.pdf`. */
export function newFileKey(folder: string, extension: string): string {
  const key = `${folder}/${randomUUID()}.${extension}`
  if (!KEY.test(key)) throw new Error('newFileKey: bad folder or extension')
  return key
}

function checkKey(key: string) {
  // Also what keeps a key from reaching outside the store's folder on disk.
  if (!KEY.test(key)) throw new Error('file store: malformed key')
}

export function sha256Hex(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Local development: files under `dir`, readable by this user only. */
export function diskStore(dir: string): FileStore {
  const root = path.resolve(dir)
  const where = (key: string) => {
    checkKey(key)
    return path.join(root, key)
  }
  return {
    async put(key, bytes, contentType) {
      const file = where(key)
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
      // 'wx': fail if it exists. The content type sits beside it.
      await writeFile(file, bytes, { flag: 'wx', mode: 0o600 })
      await writeFile(`${file}.type`, contentType, { flag: 'wx', mode: 0o600 })
    },
    async get(key) {
      const file = where(key)
      try {
        const [bytes, contentType] = await Promise.all([readFile(file), readFile(`${file}.type`, 'utf8')])
        return { bytes: new Uint8Array(bytes), contentType }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw err
      }
    },
  }
}

/** Tests. */
export function memoryStore(): FileStore & { files: Map<string, StoredFile> } {
  const files = new Map<string, StoredFile>()
  return {
    files,
    async put(key, bytes, contentType) {
      checkKey(key)
      if (files.has(key)) throw new Error('file store: key exists')
      files.set(key, { bytes: new Uint8Array(bytes), contentType })
    },
    async get(key) {
      checkKey(key)
      return files.get(key) ?? null
    },
  }
}

export const NO_STORAGE = "File uploads aren't set up on this server yet. Ask your administrator."

/** No storage configured: reads find nothing, writes are refused with a message people can act on. */
export const noStore: FileStore = {
  async put() {
    throw new UserError(NO_STORAGE, 409)
  },
  async get() {
    return null
  },
}

const envSchema = z
  .object({
    FILE_STORE: z.enum(['local', 'none']).default('none'),
    FILE_DIR: z.string().min(1).default('.data/files'),
    NODE_ENV: z.string().optional(),
    VERCEL_ENV: z.string().optional(),
  })
  .refine(
    (e) => !(e.FILE_STORE === 'local' && (e.NODE_ENV === 'production' || e.VERCEL_ENV)),
    "FILE_STORE=local keeps files on this machine's disk; it is for local development only",
  )

let cached: FileStore | undefined

/** The store for this server, from FILE_STORE (and FILE_DIR for `local`). */
export function fileStore(): FileStore {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env)
    if (!parsed.success) {
      throw new Error(`Server configuration error: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
    }
    cached = parsed.data.FILE_STORE === 'local' ? diskStore(parsed.data.FILE_DIR) : noStore
  }
  return cached
}

// --- Uploaded PDFs ----------------------------------------------------------------------

/** Under Vercel's 4.5 MB request body limit, with room for the form fields. */
export const MAX_PDF_BYTES = 4 * 1024 * 1024

/**
 * The request's multipart form, refused once more than `maxBytes` have arrived. Counts the bytes
 * as they come, so a chunked request with no Content-Length can't make the server buffer more
 * (review finding 1). Call only after the access check.
 */
export async function readLimitedForm(request: Request, maxBytes: number): Promise<FormData> {
  const tooLarge = () => new UserError('The upload is too large. The limit is 4 MB.')
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > maxBytes) throw tooLarge()
  if (!request.body) throw new UserError('Send the form with its file attached.')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw tooLarge()
    }
    chunks.push(value)
  }
  const body = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    body.set(c, at)
    at += c.byteLength
  }
  try {
    return await new Response(body, { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData()
  } catch {
    throw new UserError('Send the form with its file attached.')
  }
}

/** The whole request may be this big: the file plus room for the form fields. */
export const MAX_UPLOAD_REQUEST_BYTES = MAX_PDF_BYTES + 64 * 1024

/** Bytes of an uploaded PDF, or a UserError saying what is wrong with it. */
export async function readPdfUpload(file: unknown): Promise<Uint8Array> {
  if (!(file instanceof Blob) || file.size === 0) throw new UserError('Attach the policy as a PDF.')
  if (file.size > MAX_PDF_BYTES) throw new UserError('The PDF is too large. The limit is 4 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  // The file's own first bytes, not its name or the type the browser claims.
  if (!startsWith(bytes, '%PDF-')) throw new UserError('That file is not a PDF.')
  return bytes
}

// Receipts (ticket 06): a PDF or a photo. The type comes from the file's own first bytes.
export const RECEIPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const
export type ReceiptType = (typeof RECEIPT_TYPES)[number]
export const MAX_RECEIPT_BYTES = MAX_PDF_BYTES

/** The receipt's bytes and real type; null if no file was attached; a UserError if it can't be used. */
export async function readReceiptUpload(file: unknown): Promise<{ bytes: Uint8Array; contentType: ReceiptType } | null> {
  if (file == null || file === '' || (file instanceof Blob && file.size === 0)) return null
  if (!(file instanceof Blob)) throw new UserError('Attach the receipt as a file.')
  if (file.size > MAX_RECEIPT_BYTES) throw new UserError('The receipt is too large. The limit is 4 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const contentType = receiptType(bytes)
  if (!contentType) throw new UserError('Attach the receipt as a PDF, JPEG or PNG.')
  return { bytes, contentType }
}

function receiptType(bytes: Uint8Array): ReceiptType | null {
  if (startsWith(bytes, '%PDF-')) return 'application/pdf'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length > png.length && png.every((b, i) => bytes[i] === b)) return 'image/png'
  return null
}

export const EXTENSION: Record<ReceiptType, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }

function startsWith(bytes: Uint8Array, text: string) {
  if (bytes.length < text.length) return false
  for (let i = 0; i < text.length; i++) if (bytes[i] !== text.charCodeAt(i)) return false
  return true
}

/**
 * Headers for sending a stored file to the browser: never cached, never sniffed into another
 * type. Anything but a PDF also gets a sandboxing CSP, so it can't run as a page. PDFs don't:
 * Chrome's PDF viewer won't open a sandboxed document. They were checked to start with %PDF-
 * on upload, and with nosniff the browser treats them as PDF only.
 */
export function downloadHeaders(contentType: string, filename: string, size: number): Record<string, string> {
  const safe = filename.replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 100) || 'file'
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Length': String(size),
    'Content-Disposition': `inline; filename="${safe}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  }
  if (contentType !== 'application/pdf') headers['Content-Security-Policy'] = "sandbox; default-src 'none'"
  return headers
}
