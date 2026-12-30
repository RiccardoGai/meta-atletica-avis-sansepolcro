import Image from 'next/image'

import type { Brand } from '@/lib/brands'

/** Logo and name together: the two clubs share the same blue, so colour alone is not enough. */
export function BrandBadge({ brand, small = false }: { brand: Brand; small?: boolean }) {
  const ribbon = brand.ribbon === 'night' ? 'ribbon ribbon--night' : 'ribbon'
  return (
    <span className={`flex items-center ${small ? 'gap-2' : 'gap-4'}`}>
      <span className={`grid flex-none place-items-center ${small ? 'h-7 w-8' : 'h-14 w-20'}`}>
        {brand.logoPath && (
          <Image
            src={brand.logoPath}
            alt=""
            width={80}
            height={56}
            draggable={false}
            className="h-full w-full object-contain"
          />
        )}
      </span>
      <span className={small ? `${ribbon} px-3 py-1 text-[10px] leading-[1.3] tracking-[0.06em]` : ribbon}>
        {brand.name}
      </span>
    </span>
  )
}
