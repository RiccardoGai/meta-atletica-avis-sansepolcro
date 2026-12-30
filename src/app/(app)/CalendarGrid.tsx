'use client'

import Link from 'next/link'
import { useState, useTransition, type DragEvent } from 'react'

import { BrandBadge } from '@/components/BrandBadge'
import { StatusBadge } from '@/components/StatusBadge'
import type { Brand } from '@/lib/brands'
import { displayStatus, PLATFORM_LABELS, POST_TYPE_LABELS } from '@/lib/post-rules'
import type { PostSummary } from '@/lib/posts'
import { formatDay, toRomeLocal } from '@/lib/time'

import { move } from './post/actions'

const DRAG_TYPE = 'application/x-post-id'

interface Props {
  days: string[]
  posts: PostSummary[]
  brands: Brand[]
  today: string
  /** In the monthly view, the days of the other months are dimmed. */
  month: string | null
}

export function CalendarGrid({ days, posts, brands, today, month }: Props) {
  const [message, setMessage] = useState('')
  const [overDay, setOverDay] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function drop(event: DragEvent, day: string) {
    event.preventDefault()
    setOverDay(null)
    const post = posts.find(({ id }) => id === event.dataTransfer.getData(DRAG_TYPE))
    if (!post?.scheduledAt || toRomeLocal(post.scheduledAt).startsWith(day)) return
    startTransition(async () => setMessage(await move({ id: post.id, version: post.updatedAt }, day)))
  }

  return (
    <>
      <p role="status" className="m-0 min-h-7 py-2 font-semibold text-heading">
        {pending ? 'Sposto il post…' : message}
      </p>
      <div className="hidden grid-cols-7 gap-px lg:grid" aria-hidden="true">
        {days.slice(0, 7).map((day) => (
          <span key={day} className="eyebrow px-2 pb-2">
            {formatDay(day, { weekday: 'short' })}
          </span>
        ))}
      </div>
      {/* A grid on large screens; on the phone, a list of the days that have posts. */}
      <ol className="m-0 grid list-none gap-3 p-0 lg:grid-cols-7 lg:gap-px lg:border lg:border-line lg:bg-line">
        {days.map((day) => {
          const dayPosts = posts.filter((post) => post.scheduledAt && toRomeLocal(post.scheduledAt).startsWith(day))
          const outside = month !== null && !day.startsWith(month)
          const background = day === overDay ? 'bg-blue-100' : day === today ? 'bg-blue-50' : 'bg-white'
          return (
            <li
              key={day}
              className={`${dayPosts.length ? '' : 'hidden lg:block'} min-w-0 p-3 lg:min-h-36 lg:p-2 ${background}`}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
                event.preventDefault()
                setOverDay(day)
              }}
              onDragLeave={() => setOverDay(null)}
              onDrop={(event) => drop(event, day)}
            >
              <span className={`mb-2 block font-semibold ${outside ? 'text-gray-500' : 'text-heading'}`}>
                <span className="lg:hidden">{formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                <span className="hidden lg:inline">{formatDay(day, { day: 'numeric' })}</span>
                {day === today && <span className="ml-2 text-[13px]">Oggi</span>}
              </span>
              <ul className="m-0 grid list-none gap-2 p-0">
                {dayPosts.map((post) => (
                  <li key={post.id}>
                    <PostCard post={post} brand={brands.find((brand) => brand.id === post.brandId)!} />
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ol>
    </>
  )
}

function PostCard({ post, brand }: { post: PostSummary; brand: Brand }) {
  const movable = ['draft', 'approved', 'error'].includes(post.status)
  return (
    <Link
      href={`/post/${post.id}`}
      draggable={movable}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, post.id)
        event.dataTransfer.effectAllowed = 'move'
      }}
      className="block rounded-box border border-line bg-white p-2 text-[13px] leading-[1.45] hover:border-action"
    >
      <BrandBadge brand={brand} small />
      <span className="mt-2 flex flex-wrap items-center justify-between gap-x-2">
        <span className="font-semibold text-heading">
          {post.scheduledAt ? toRomeLocal(post.scheduledAt).slice(11) : 'Senza data'}
        </span>
        <StatusBadge status={displayStatus(post)} />
      </span>
      <span className="mt-1 line-clamp-2 break-words">{post.caption || POST_TYPE_LABELS[post.type]}</span>
      <span className="mt-1 block text-gray-600">
        {post.platforms.map((platform) => PLATFORM_LABELS[platform]).join(', ') || 'Nessun canale'}
      </span>
    </Link>
  )
}
