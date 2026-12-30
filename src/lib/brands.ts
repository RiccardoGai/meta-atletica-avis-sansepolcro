import 'server-only'

import type { Platform } from './post-rules'
import type { Access } from './session'
import { createAdminClient } from './supabase'

export interface Brand {
  id: string
  name: string
  logoPath: string | null
  ribbon: 'blue' | 'night'
}

export interface Channel {
  id: string
  platform: Platform
  status: 'disconnected' | 'connected' | 'error'
  /** Page name or @username on Meta. */
  metaName: string | null
  metaId: string | null
}

export async function listBrandsWithChannels(access: Access): Promise<(Brand & { channels: Channel[] })[]> {
  const { data, error } = await createAdminClient(access)
    .from('brands')
    .select('id, name, logoPath:logo_path, ribbon, channels(id, platform, status, metaName:meta_name, metaId:meta_id)')
    .order('name')
    .order('platform', { referencedTable: 'channels' })
  if (error) throw new Error(`Cannot read the brands: ${error.message}`)
  return data
}
