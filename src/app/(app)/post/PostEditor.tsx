'use client'

import { useState, useTransition } from 'react'

import { BrandBadge } from '@/components/BrandBadge'
import type { Brand } from '@/lib/brands'
import {
  approvalProblems,
  INSTAGRAM_CAPTION_LENGTH,
  PLATFORM_LABELS,
  POST_TYPE_LABELS,
  type Platform,
  type PostType,
} from '@/lib/post-rules'
import type { Post, PostImage } from '@/lib/posts'
import { formatDateTime, romeToUtc, toRomeLocal } from '@/lib/time'

import { approve, remove, retry, save, unapprove } from './actions'
import { MediaEditor } from './MediaEditor'
import { PostPreview } from './PostPreview'
import { PublishProgress } from './PublishProgress'

interface Props {
  brands: Brand[]
  /** Null for a new post. */
  post: Post | null
  initialBrandId: string | null
}

const PLATFORMS = Object.keys(PLATFORM_LABELS) as Platform[]
const POST_TYPES = Object.keys(POST_TYPE_LABELS) as PostType[]

export function PostEditor({ brands, post, initialBrandId }: Props) {
  // No brand is chosen in advance: posting for the wrong club is the mistake to avoid.
  const [initial] = useState(() => ({
    brandId: initialBrandId,
    type: post?.type ?? ('single' as PostType),
    caption: post?.caption ?? '',
    scheduledLocal: post?.scheduledAt ? toRomeLocal(post.scheduledAt) : '',
    platforms: post?.platforms ?? PLATFORMS,
    media: post?.media ?? ([] as PostImage[]),
  }))
  const [form, setForm] = useState(initial)
  const [message, setMessage] = useState('')
  const [uploading, setUploading] = useState(false)
  const [pending, startTransition] = useTransition()

  const change = (changes: Partial<typeof form>) => {
    setMessage('')
    setForm((current) => ({ ...current, ...changes }))
  }
  const dirty = post === null || JSON.stringify(form) !== JSON.stringify(initial)
  const busy = pending || uploading
  const brand = brands.find(({ id }) => id === form.brandId)
  const ref = post && { id: post.id, version: post.updatedAt }
  const scheduledAt = romeToUtc(form.scheduledLocal)
  const problems = approvalProblems({ ...form, scheduledAt })

  /** Actions leave the page when they succeed, so a message always means that something went wrong. */
  const run = (action: () => Promise<string>) => {
    setMessage('')
    startTransition(async () => setMessage((await action()) ?? ''))
  }

  function submit() {
    const { brandId, media, ...rest } = form
    if (!brandId) return setMessage('Scegli la società.')
    run(() => save({ ...rest, brandId, media: media.map(({ path, alt }) => ({ path, alt })) }, ref))
  }

  return (
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="panel">
        <fieldset disabled={busy || post?.frozen} className="m-0 grid min-w-0 gap-7 border-0 p-0">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="field-label p-0">Società</legend>
            <div className="grid gap-2 xs:grid-cols-2">
              {brands.map((option) => (
                <label
                  key={option.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-box border-2 p-3 ${
                    form.brandId === option.id ? 'border-action bg-blue-50' : 'border-line'
                  }`}
                >
                  <input
                    type="radio"
                    name="brand"
                    checked={form.brandId === option.id}
                    onChange={() => change({ brandId: option.id })}
                  />
                  <BrandBadge brand={option} small />
                </label>
              ))}
            </div>
          </fieldset>

          <div role="group" aria-label="Tipo di post">
            <span className="field-label">Tipo</span>
            <div className="flex flex-wrap gap-2">
              {POST_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={form.type === type}
                  onClick={() => change({ type })}
                  className="tab"
                >
                  {POST_TYPE_LABELS[type]}
                </button>
              ))}
            </div>
          </div>

          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="field-label p-0">Canali</legend>
            <div className="flex flex-wrap gap-x-8">
              {PLATFORMS.map((platform) => (
                <label key={platform} className="flex min-h-12 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={form.platforms.includes(platform)}
                    onChange={({ target }) =>
                      change({
                        platforms: PLATFORMS.filter((item) =>
                          item === platform ? target.checked : form.platforms.includes(item),
                        ),
                      })
                    }
                  />
                  {PLATFORM_LABELS[platform]}
                </label>
              ))}
            </div>
          </fieldset>

          <MediaEditor
            media={form.media}
            type={form.type}
            onChange={(update) => setForm((current) => ({ ...current, media: update(current.media) }))}
            onUploading={setUploading}
          />

          <div>
            <label htmlFor="caption" className="field-label">
              Testo
            </label>
            <textarea
              id="caption"
              rows={8}
              value={form.caption}
              onChange={({ target }) => change({ caption: target.value })}
              className="search-input h-auto py-3 leading-[1.6]"
              aria-describedby="caption-help"
            />
            <p id="caption-help" className="m-0 text-[14px] text-gray-600">
              {form.type === 'story'
                ? 'Nelle storie il testo non viene pubblicato: scrivilo nell’immagine.'
                : `${form.caption.length} caratteri. Instagram ne accetta ${INSTAGRAM_CAPTION_LENGTH}.`}
            </p>
          </div>

          <div>
            <label htmlFor="scheduled" className="field-label">
              Data e ora (italiana)
            </label>
            <input
              id="scheduled"
              type="datetime-local"
              value={form.scheduledLocal}
              onChange={({ target }) => change({ scheduledLocal: target.value })}
              className="search-input max-w-[320px]"
            />
          </div>
        </fieldset>
      </div>

      <div className="grid gap-6 lg:sticky lg:top-6">
        <PostPreview brand={brand} type={form.type} caption={form.caption} media={form.media} />

        <section className="panel" aria-label="Stato e azioni">
          <p className="m-0">
            {scheduledAt ? (
              <>
                Data prevista: <strong className="text-heading">{formatDateTime(scheduledAt)}</strong>
              </>
            ) : (
              'Nessuna data scelta.'
            )}
          </p>
          {post && post.status !== 'draft' && post.status !== 'approved' && <PublishProgress post={post} />}
          {ref && post.status === 'error' && !dirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const uncertain = post.targets.some((target) => target.error === 'uncertain')
                const question = uncertain
                  ? 'Hai controllato sul canale che NON sia già uscito? Se è già lì, riprovando uscirebbe due volte.'
                  : 'Pubblicare subito quello che non è uscito?'
                if (window.confirm(question)) run(() => retry(ref))
              }}
              className="button button--solid mt-5 w-full"
            >
              {pending ? 'Attendi…' : 'Riprova ora'}
            </button>
          )}
          {post?.frozen ? (
            <p className="mb-0">Il post è in pubblicazione o già uscito: non si può più modificare.</p>
          ) : (
            <>
              {post?.status === 'approved' && (
                <p className="mb-0 border-l-4 border-warning pl-3 text-heading">
                  Il post è approvato. Se salvi una modifica, anche solo la data, torna in bozza.
                </p>
              )}
              {post?.status !== 'approved' && problems.length > 0 && (
                <div className="mt-4 border-l-4 border-warning pl-3 text-heading">
                  <p className="m-0 font-semibold">Prima di approvare:</p>
                  <ul className="m-0 pl-5">
                    {problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="mt-5 grid gap-3">
                {dirty && (
                  <button type="button" disabled={busy} onClick={submit} className="button button--solid">
                    {pending ? 'Attendi…' : post ? 'Salva modifiche' : 'Salva bozza'}
                  </button>
                )}
                {ref && !dirty && post.status === 'draft' && (
                  <button
                    type="button"
                    disabled={busy || problems.length > 0}
                    onClick={() => run(() => approve(ref))}
                    className="button button--solid disabled:cursor-not-allowed disabled:bg-gray-500"
                  >
                    {pending ? 'Attendi…' : 'Approva'}
                  </button>
                )}
                {ref && !dirty && post.status === 'approved' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => unapprove(ref))}
                    className="button button--outline"
                  >
                    Riporta in bozza
                  </button>
                )}
                {ref && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm('Eliminare questo post e le sue immagini? Non si può annullare.')) {
                        run(() => remove(ref))
                      }
                    }}
                    className="button button--outline"
                  >
                    Elimina
                  </button>
                )}
              </div>
            </>
          )}
          <p role="alert" className={message ? 'mb-0 border-l-4 border-error pl-3 text-heading' : 'sr-only'}>
            {message}
          </p>
        </section>
      </div>
    </div>
  )
}
