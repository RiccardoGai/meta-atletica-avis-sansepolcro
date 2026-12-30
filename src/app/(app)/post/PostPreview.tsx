import { useState } from 'react'

import { BrandBadge } from '@/components/BrandBadge'
import { MediaImage } from '@/components/MediaImage'
import type { Brand } from '@/lib/brands'
import type { PostType } from '@/lib/post-rules'
import type { PostImage } from '@/lib/posts'

interface Props {
  brand: Brand | undefined
  type: PostType
  caption: string
  media: PostImage[]
}

export function PostPreview({ brand, type, caption, media }: Props) {
  const [selected, setSelected] = useState(0)
  const index = Math.min(selected, media.length - 1)
  const image = media[index]
  // In a carousel Instagram crops every image like the first one.
  const ratio = type === 'story' ? '9 / 16' : media[0] ? `${media[0].width} / ${media[0].height}` : '4 / 5'

  return (
    <section className="rounded-box border border-line bg-white" aria-label="Anteprima">
      <div className="p-4">{brand ? <BrandBadge brand={brand} small /> : 'Scegli la società.'}</div>
      <div
        className="grid max-h-[560px] w-full place-items-center overflow-hidden bg-blue-50"
        style={{ aspectRatio: ratio }}
      >
        {image ? (
          <MediaImage
            src={image.url}
            alt={image.alt || `Immagine ${index + 1}`}
            className={`h-full w-full ${type === 'story' ? 'object-contain' : 'object-cover'}`}
          />
        ) : (
          <span className="text-gray-600">Nessuna immagine</span>
        )}
      </div>
      {media.length > 1 && (
        <div className={`flex flex-wrap gap-2 p-4 ${type === 'story' ? '' : 'pb-0'}`}>
          {media.map((item, position) => (
            <button
              key={item.path}
              type="button"
              aria-pressed={position === index}
              aria-label={`Mostra l’immagine ${position + 1}`}
              onClick={() => setSelected(position)}
              className="tab"
            >
              {position + 1}
            </button>
          ))}
        </div>
      )}
      {type !== 'story' && (
        <p className="m-0 p-4 text-[15px] leading-[1.55] break-words whitespace-pre-wrap">{caption || 'Senza testo'}</p>
      )}
    </section>
  )
}
