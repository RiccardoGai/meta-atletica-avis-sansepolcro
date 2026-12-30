'use client'

import { useState } from 'react'

import { MediaImage } from '@/components/MediaImage'
import type { PostType } from '@/lib/post-rules'
import type { PostImage } from '@/lib/posts'

import { finishUpload, startUpload } from './actions'

const MAX_FILE_BYTES = 25 * 1024 * 1024

interface Props {
  media: PostImage[]
  type: PostType
  onChange: (update: (media: PostImage[]) => PostImage[]) => void
  onUploading: (uploading: boolean) => void
}

export function MediaEditor({ media, type, onChange, onUploading }: Props) {
  const [message, setMessage] = useState('')
  const [progress, setProgress] = useState('')

  async function upload(files: File[]) {
    const refused: string[] = []
    setMessage('')
    onUploading(true)
    // One at a time: it keeps the chosen order and does not choke a phone connection.
    for (const [index, file] of files.entries()) {
      setProgress(`Carico ${index + 1} di ${files.length}…`)
      const image = file.size <= MAX_FILE_BYTES ? await uploadOne(file).catch(() => null) : null
      if (image) onChange((current) => [...current, { ...image, alt: '' }])
      else refused.push(file.name)
    }
    setProgress('')
    onUploading(false)
    if (refused.length) {
      setMessage(
        `Non caricate: ${refused.join(', ')}. Servono immagini JPEG, PNG o WebP, larghe almeno 320 px, fino a 25 MB.`,
      )
    }
  }

  const swap = (index: number, other: number) =>
    onChange((current) => {
      const next = [...current]
      ;[next[index], next[other]] = [next[other], next[index]]
      return next
    })

  return (
    <div>
      <span className="field-label">Immagini</span>
      <label className="button button--outline has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-blue-400">
        Aggiungi immagini
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={({ target }) => {
            const files = [...(target.files ?? [])]
            // Emptied, so that the same file can be chosen again.
            target.value = ''
            if (files.length) void upload(files)
          }}
          className="sr-only"
        />
      </label>
      <p className="mt-2 mb-0 text-[14px] text-gray-600">
        Consigliate: 1080×1350 per i post, 1080×1920 per le storie. Le immagini diventano JPEG da sole.
        {type === 'story' && ' Ogni immagine è una storia: escono una dopo l’altra, in questo ordine.'}
      </p>
      <p role="status" className={progress ? 'm-0 font-semibold text-heading' : 'sr-only'}>
        {progress}
      </p>
      <p role="alert" className={message ? 'mb-0 border-l-4 border-error pl-3 text-heading' : 'sr-only'}>
        {message}
      </p>

      <ol className="mt-4 mb-0 grid list-none gap-3 p-0">
        {media.map((image, index) => (
          <li key={image.path} className="flex flex-wrap gap-4 rounded-box border border-line p-3">
            <MediaImage src={image.url} alt="" className="h-28 w-22 flex-none bg-blue-50 object-contain" />
            <div className="grid min-w-0 flex-1 basis-52 content-start gap-2">
              <span className="text-[14px] text-gray-600">
                {index + 1} di {media.length} · {image.width}×{image.height}
              </span>
              {type !== 'story' && (
                <label className="block text-[14px]">
                  Descrizione per chi non vede l’immagine
                  <input
                    type="text"
                    maxLength={1000}
                    value={image.alt}
                    onChange={({ target }) =>
                      onChange((current) =>
                        current.map((item) => (item.path === image.path ? { ...item, alt: target.value } : item)),
                      )
                    }
                    className="search-input h-12 text-[16px]"
                  />
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                {media.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => swap(index, index - 1)}
                      aria-label={`Sposta l’immagine ${index + 1} prima`}
                      className="tab disabled:opacity-40"
                    >
                      Prima
                    </button>
                    <button
                      type="button"
                      disabled={index === media.length - 1}
                      onClick={() => swap(index, index + 1)}
                      aria-label={`Sposta l’immagine ${index + 1} dopo`}
                      className="tab disabled:opacity-40"
                    >
                      Dopo
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onChange((current) => current.filter((item) => item.path !== image.path))}
                  aria-label={`Togli l’immagine ${index + 1}`}
                  className="tab"
                >
                  Togli
                </button>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

async function uploadOne(file: File) {
  const { path, uploadUrl } = await startUpload()
  const response = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })
  return response.ok ? finishUpload(path) : null
}
