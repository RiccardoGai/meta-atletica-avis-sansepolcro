import 'server-only'

import { requireUser } from './session'
import { createAdminClient } from './supabase'

export interface Brand {
  id: string
  name: string
  logoPath: string | null
  ribbon: 'blue' | 'night'
}

export interface Channel {
  id: string
  platform: 'facebook' | 'instagram'
  status: 'disconnected' | 'connected' | 'error'
}

export async function listBrandsWithChannels(): Promise<(Brand & { channels: Channel[] })[]> {
  await requireUser()
  const { data, error } = await createAdminClient()
    .from('brands')
    .select('id, name, logoPath:logo_path, ribbon, channels(id, platform, status)')
    .order('name')
    .order('platform', { referencedTable: 'channels' })
  if (error) throw new Error(`Cannot read the brands: ${error.message}`)
  return data
}
