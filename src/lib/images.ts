import 'server-only'

import { randomUUID } from 'node:crypto'
import sharp from 'sharp'

import type { Access } from './session'
import { createAdminClient } from './supabase'

const BUCKET = 'post-media'
const MIN_WIDTH = 320
// Instagram's largest width. The height limit only stops absurdly long images.
const MAX_SIZE = { width: 1440, height: 2560 }
const PREVIEW_SECONDS = 60 * 60

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const INCOMING_PATH = new RegExp(`^incoming/${UUID}$`)
// The size is part of the name, so it always comes from the server and never from the page.
const STORED_PATH = new RegExp(`^media/${UUID}-(\\d{1,4})x(\\d{1,4})\\.jpg$`)

export interface StoredImage {
  path: string
  url: string
  width: number
  height: number
}

/** Width and height of a stored image, or null when the path is not one of ours. */
export function storedImageSize(path: string): { width: number; height: number } | null {
  const match = STORED_PATH.exec(path)
  return match && { width: Number(match[1]), height: Number(match[2]) }
}

/** A one-time address where the original file can be sent, without passing through the app server. */
export async function createUpload(access: Access): Promise<{ path: string; uploadUrl: string }> {
  const path = `incoming/${randomUUID()}`
  const { data, error } = await createAdminClient(access).storage.from(BUCKET).createSignedUploadUrl(path)
  if (error) throw new Error(`Cannot prepare the upload: ${error.message}`)
  return { path, uploadUrl: data.signedUrl }
}

/** Turns an uploaded file into a JPEG that Meta accepts. Null when it is not a usable image. */
export async function processUpload(access: Access, path: string): Promise<StoredImage | null> {
  if (!INCOMING_PATH.test(path)) return null
  const store = createAdminClient(access).storage.from(BUCKET)
  const { data: original, error } = await store.download(path)
  if (error) throw new Error(`Cannot read the uploaded file: ${error.message}`)

  let result
  try {
    // Re-encoding also drops the metadata, such as the place where a photo was taken.
    result = await sharp(await original.arrayBuffer(), { limitInputPixels: 100_000_000 })
      .rotate()
      .resize({ ...MAX_SIZE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true })
  } catch {
    result = null
  }
  await store.remove([path])
  if (!result || result.info.width < MIN_WIDTH) return null

  const { width, height } = result.info
  const storedPath = `media/${randomUUID()}-${width}x${height}.jpg`
  const { error: uploadError } = await store.upload(storedPath, result.data, { contentType: 'image/jpeg' })
  if (uploadError) throw new Error(`Cannot store the image: ${uploadError.message}`)
  const urls = await signImages(access, [storedPath])
  return { path: storedPath, url: urls.get(storedPath) ?? '', width, height }
}

/** Temporary addresses for showing the images, by path. */
export async function signImages(access: Access, paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map()
  const { data, error } = await createAdminClient(access).storage.from(BUCKET).createSignedUrls(paths, PREVIEW_SECONDS)
  if (error) throw new Error(`Cannot sign the images: ${error.message}`)
  return new Map(data.flatMap(({ path, signedUrl }) => (path && signedUrl ? [[path, signedUrl]] : [])))
}

/** A leftover file does no harm, so a failure here must not undo what the person did. */
export async function removeImages(access: Access, paths: string[]): Promise<void> {
  if (!paths.length) return
  const { error } = await createAdminClient(access).storage.from(BUCKET).remove(paths)
  if (error) console.error(`Cannot remove ${paths.length} images: ${error.message}`)
}
