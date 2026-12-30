/**
 * Phase 1 trial: can we publish through Meta with standard access?
 *
 *   npm run meta                     lists permissions, Pages and Instagram accounts (read only)
 *   npm run meta -- --page ID --channel facebook|instagram --image URL [--caption TEXT] [--draft | --confirm]
 *
 * Without --draft or --confirm it only shows what it would publish.
 * --draft uploads the photo to Meta without publishing it. Only --confirm publishes.
 */
import { parseArgs } from 'node:util'

import {
  checkImage,
  createMetaClient,
  draftOnFacebook,
  draftOnInstagram,
  MetaError,
  publishToFacebook,
  publishToInstagram,
} from '../src/lib/meta.ts'

interface Page {
  id: string
  name: string
  access_token?: string
  instagram_business_account?: { id: string; username: string }
}

const REQUIRED_PERMISSIONS = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
]

async function main() {
  const { values: args } = parseArgs({
    options: {
      page: { type: 'string' },
      channel: { type: 'string' },
      image: { type: 'string' },
      caption: { type: 'string', default: 'Prova di pubblicazione' },
      draft: { type: 'boolean', default: false },
      confirm: { type: 'boolean', default: false },
    },
  })

  if (args.draft && args.confirm) throw new Error('Scegli --draft oppure --confirm, non entrambi.')

  const token = process.env.META_USER_TOKEN
  if (!token) throw new Error('Manca META_USER_TOKEN nel file .env.')
  const user = createMetaClient(token)

  const permissions = await user.get<{ data: { permission: string; status: string }[] }>('/me/permissions')
  const granted = new Set(permissions.data.filter((p) => p.status === 'granted').map((p) => p.permission))
  const missing = REQUIRED_PERMISSIONS.filter((permission) => !granted.has(permission))

  const { data: pages } = await user.get<{ data: Page[] }>('/me/accounts', {
    fields: 'id,name,access_token,instagram_business_account{id,username}',
    limit: '100',
  })

  if (!args.page) {
    console.log(missing.length ? `Permessi mancanti: ${missing.join(', ')}` : 'Permessi: tutti presenti')
    if (!pages.length) console.log('Nessuna pagina visibile: controlla quali pagine hai autorizzato per questo token.')
    for (const page of pages) {
      const instagram = page.instagram_business_account
      console.log(`\n${page.name}  (--page ${page.id})`)
      // Without instagram_basic Meta may leave the account out, so its absence proves nothing.
      const absent = granted.has('instagram_basic')
        ? 'nessun profilo professionale collegato'
        : 'non verificabile, manca il permesso instagram_basic'
      console.log(`  Instagram: ${instagram ? `@${instagram.username}` : absent}`)
    }
    return
  }

  const { channel, image, caption } = args
  if (channel !== 'facebook' && channel !== 'instagram') throw new Error('Indica --channel facebook o instagram.')
  if (!image) throw new Error("Indica l'immagine con --image URL.")

  const page = pages.find((p) => p.id === args.page)
  if (!page) throw new Error(`Pagina ${args.page} non trovata. Lancia "npm run meta" per vedere quelle disponibili.`)
  if (!page.access_token) throw new Error(`Meta non ha dato il token della pagina ${page.name}.`)
  const instagram = page.instagram_business_account
  if (channel === 'instagram' && !instagram) throw new Error(`Nessun Instagram professionale collegato a ${page.name}.`)

  const imageProblem = await checkImage(image)
  if (imageProblem) throw new Error(imageProblem)

  console.log(`Canale:   ${channel === 'instagram' ? `Instagram @${instagram!.username}` : `Facebook ${page.name}`}`)
  console.log(`Immagine: ${image}\nTesto:    ${caption}`)
  if (!args.draft && !args.confirm) {
    console.log('\nNiente è stato pubblicato. Per pubblicare davvero aggiungi --confirm.')
    return
  }

  const client = createMetaClient(page.access_token)
  const post = { imageUrl: image, caption }

  if (args.draft) {
    const draftId =
      channel === 'instagram'
        ? await draftOnInstagram(client, instagram!.id, post)
        : await draftOnFacebook(client, page.id, post)
    console.log(`\nCaricato su Meta senza pubblicare. ID: ${draftId}`)
    return
  }

  const id =
    channel === 'instagram'
      ? await publishToInstagram(client, instagram!.id, post)
      : await publishToFacebook(client, page.id, post)
  console.log(`\nPubblicato. ID: ${id}`)

  // The post is out: a failure from here on must not look like a failed publication.
  const field = channel === 'instagram' ? 'permalink' : 'permalink_url'
  try {
    const result = await client.get<Record<string, string>>(`/${id}`, { fields: field })
    console.log(`Link: ${result[field]}`)
  } catch {
    console.log('Link non disponibile: cerca il post sul canale.')
  }
}

main().catch((error: Error) => {
  console.error(`Errore: ${error.message}`)
  if (error instanceof MetaError && error.uncertain) {
    console.error('Esito incerto: il post potrebbe essere uscito. Controlla sul canale prima di riprovare.')
  }
  process.exitCode = 1
})
