import Image from 'next/image'

import type { Brand } from '@/lib/brands'

/** Logo and name together: the two clubs share the same blue, so colour alone is not enough. */
export function BrandBadge({ brand }: { brand: Brand }) {
  return (
    <div className="flex items-center gap-4">
      <div className="grid h-14 w-20 flex-none place-items-center">
        {brand.logoPath ? (
          <Image src={brand.logoPath} alt="" width={80} height={56} className="max-h-full object-contain" />
        ) : (
          <span
            className="display grid h-14 w-14 place-items-center rounded-box border border-line text-[30px]"
            aria-hidden="true"
          >
            {brand.name[0]}
          </span>
        )}
      </div>
      <span className={brand.ribbon === 'night' ? 'ribbon ribbon--night' : 'ribbon'}>{brand.name}</span>
    </div>
  )
}
