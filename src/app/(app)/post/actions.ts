'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { createUpload, processUpload, type StoredImage } from '@/lib/images'
import { approvalProblems } from '@/lib/post-rules'
import {
  approvePost,
  deletePost,
  getPost,
  PostError,
  reschedulePost,
  retryPost,
  savePost,
  unapprovePost,
  type PostInput,
} from '@/lib/posts'
import { requireUser } from '@/lib/session'
import { moveToDay, romeToUtc } from '@/lib/time'

export type PostNotice = 'salvato' | 'bozza' | 'approvato' | 'ritirato' | 'riprova'

const postRef = z.object({ id: z.uuid(), version: z.string().max(40) })
type PostRef = z.infer<typeof postRef>

const postForm = z.object({
  brandId: z.string().max(40),
  type: z.enum(['single', 'carousel', 'story']),
  caption: z.string().max(20_000),
  /** Italian time, as written in the date field; empty when there is no date yet. */
  scheduledLocal: z.string(),
  platforms: z.array(z.enum(['facebook', 'instagram'])).max(2),
  media: z.array(z.object({ path: z.string(), alt: z.string().max(1000) })).max(40),
})
export type PostForm = z.infer<typeof postForm>

const MESSAGES: Record<PostError['code'], string> = {
  stale: 'Il post è cambiato dopo che hai aperto la pagina. Ricarica per vedere la versione attuale.',
  not_found: 'Il post non esiste più.',
  frozen: 'Il post è in pubblicazione o già uscito: non si può più modificare.',
  not_draft: 'Il post non è una bozza. Ricarica la pagina.',
  incomplete: 'Il post non è completo: controlla data, canali e immagini.',
  not_connected: 'Un canale di questo post non è collegato o non è ancora attivo. Controlla la pagina Canali.',
  not_error: 'Il post non ha più errori. Ricarica la pagina.',
}

/** Runs a change and returns the message to show when it is refused. */
async function attempt(change: () => Promise<void>): Promise<string | null> {
  try {
    await change()
    return null
  } catch (error) {
    if (error instanceof PostError) return MESSAGES[error.code]
    console.error(error)
    return 'Operazione non riuscita. Riprova.'
  }
}

export async function startUpload(): Promise<{ path: string; uploadUrl: string }> {
  return createUpload(await requireUser())
}

export async function finishUpload(path: string): Promise<StoredImage | null> {
  return processUpload(await requireUser(), z.string().parse(path))
}

/** On success it opens the saved post; otherwise returns the message to show. */
export async function save(formInput: PostForm, refInput: PostRef | null): Promise<string> {
  const access = await requireUser()
  const { scheduledLocal, ...form } = postForm.parse(formInput)
  const ref = postRef.nullable().parse(refInput)

  const scheduledAt = scheduledLocal ? romeToUtc(scheduledLocal) : null
  if (scheduledLocal && !scheduledAt) return "Data o ora non valida: con il cambio dell'ora, alcune ore non esistono."

  const input: PostInput = { ...form, scheduledAt }
  let id = ''
  let wasApproved = false
  const problem = await attempt(async () => {
    wasApproved = ref !== null && (await getPost(access, ref.id))?.status === 'approved'
    id = await savePost(access, input, ref ?? undefined)
  })
  return problem ?? openPost(id, wasApproved ? 'bozza' : 'salvato')
}

export async function approve(refInput: PostRef): Promise<string> {
  const access = await requireUser()
  const { id, version } = postRef.parse(refInput)
  let problems: string[] = []
  const problem = await attempt(async () => {
    const post = await getPost(access, id)
    if (!post) throw new PostError('not_found')
    if (post.updatedAt !== version) throw new PostError('stale')
    problems = approvalProblems(post)
    if (!problems.length) await approvePost(access, id, version)
  })
  return problem ?? (problems.length ? problems.join(' ') : openPost(id, 'approvato'))
}

export async function unapprove(refInput: PostRef): Promise<string> {
  const access = await requireUser()
  const { id, version } = postRef.parse(refInput)
  return (await attempt(() => unapprovePost(access, id, version))) ?? openPost(id, 'ritirato')
}

export async function retry(refInput: PostRef): Promise<string> {
  const access = await requireUser()
  const { id, version } = postRef.parse(refInput)
  return (await attempt(() => retryPost(access, id, version))) ?? openPost(id, 'riprova')
}

export async function remove(refInput: PostRef): Promise<string> {
  const access = await requireUser()
  const { id, version } = postRef.parse(refInput)
  const problem = await attempt(() => deletePost(access, id, version))
  if (problem) return problem
  revalidatePath('/', 'layout')
  redirect('/')
}

/** Moves a post to another day at the same Italian hour. Returns the message to show. */
export async function move(refInput: PostRef, day: string): Promise<string> {
  const access = await requireUser()
  const { id, version } = postRef.parse(refInput)
  let message = 'Data cambiata.'
  const problem = await attempt(async () => {
    const post = await getPost(access, id)
    if (!post?.scheduledAt) throw new PostError('not_found')
    const scheduledAt = moveToDay(post.scheduledAt, day)
    if (!scheduledAt) {
      message = "Quel giorno l'ora del post non esiste, per il cambio dell'ora. Apri il post e scegline un'altra."
      return
    }
    await reschedulePost(access, id, version, scheduledAt)
    if (post.status === 'approved') message = 'Data cambiata. Il post era approvato: è tornato in bozza.'
  })
  revalidatePath('/', 'layout')
  return problem ?? message
}

function openPost(id: string, notice: PostNotice): never {
  revalidatePath('/', 'layout')
  redirect(`/post/${id}?esito=${notice}`)
}
