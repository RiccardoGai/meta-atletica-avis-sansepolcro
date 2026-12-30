import 'server-only'

type MetaEnvName = 'META_ID_APP' | 'META_APP_SECRET' | 'TOKEN_ENCRYPTION_KEY'
type EnvName =
  | 'ALLOWED_EMAIL'
  | 'SUPABASE_URL'
  | 'SUPABASE_PUBLISHABLE_KEY'
  | 'SUPABASE_SECRET_KEY'
  | 'PUBLISH_SECRET'
  | 'SMTP_HOST'
  | 'SMTP_USER'
  | 'SMTP_PASSWORD'
  | MetaEnvName

const META_NAMES: MetaEnvName[] = ['META_ID_APP', 'META_APP_SECRET', 'TOKEN_ENCRYPTION_KEY']

export function env(name: EnvName): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing environment variable ${name} (see .env.example)`)
  return value
}

/** The rest of the app works without them: only connecting the channels and publishing need them. */
export function missingMetaEnv(): string[] {
  return META_NAMES.filter((name) => !process.env[name])
}
