import { promises as fs } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getProviderById, providerConfigs, saveProviderProfile, type ProviderConfig } from '../src/services/providerRuntime.ts'

type ProviderRecommendation = {
  provider: string
  model: string
  rationale: string
}

export function parseDotEnv(content: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const line of content.split(/\r?\n/g)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      continue
    }
    const separator = trimmed.indexOf('=')
    if (separator === -1) {
      continue
    }
    const key = trimmed.slice(0, separator).trim()
    const value = trimmed.slice(separator + 1).trim()
    env[key] = value
  }
  return env
}

export async function loadEnv(): Promise<Record<string, string>> {
  const processEnv = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
  let fileEnv: Record<string, string> = {}
  for (const filename of ['.env.local', '.env']) {
    try {
      const content = await fs.readFile(join(process.cwd(), filename), 'utf8')
      fileEnv = {
        ...fileEnv,
        ...parseDotEnv(content),
      }
    } catch {
      continue
    }
  }
  return {
    ...fileEnv,
    ...processEnv,
  }
}

function readEnvValue(env: Record<string, string>, key: string | null): string | null {
  if (!key) {
    return null
  }
  const value = env[key]
  if (!value || value.trim().length === 0) {
    return null
  }
  return value.trim()
}

function isPlaceholderSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase()
  return (
    normalized === 'sua_chave' ||
    normalized === 'your_key_here' ||
    normalized === '<your_key>' ||
    normalized === '<your_key_here>' ||
    normalized === 'replace_me' ||
    normalized === 'changeme'
  )
}

function hasUsableCredential(provider: ProviderConfig, env: Record<string, string>): boolean {
  if (provider.local || !provider.apiKeyEnv) {
    return true
  }
  const credential = readEnvValue(env, provider.apiKeyEnv)
  return credential !== null && !isPlaceholderSecret(credential)
}

function getRecommendedModel(provider: ProviderConfig, env: Record<string, string>): string {
  return readEnvValue(env, provider.modelEnv) ?? provider.defaultModel
}

export function recommendFromEnv(env: Record<string, string>): ProviderRecommendation {
  const defaultProviderId = (readEnvValue(env, 'MYHISS_DEFAULT_PROVIDER') ?? 'claude').toLowerCase()
  const configuredDefaultProvider = getProviderById(defaultProviderId)
  if (configuredDefaultProvider && hasUsableCredential(configuredDefaultProvider, env)) {
    return {
      provider: configuredDefaultProvider.id,
      model: getRecommendedModel(configuredDefaultProvider, env),
      rationale: configuredDefaultProvider.local
        ? `${configuredDefaultProvider.label} is configured as the default local runtime`
        : `${configuredDefaultProvider.label} is configured as the default provider and has a usable credential`,
    }
  }
  const firstCredentialedCloudProvider = providerConfigs.find(
    (provider) => !provider.local && hasUsableCredential(provider, env),
  )
  if (firstCredentialedCloudProvider) {
    return {
      provider: firstCredentialedCloudProvider.id,
      model: getRecommendedModel(firstCredentialedCloudProvider, env),
      rationale: `${firstCredentialedCloudProvider.label} is the first configured cloud provider with a usable credential`,
    }
  }
  const ollamaProvider = getProviderById('ollama')
  if (!ollamaProvider) {
    throw new Error('Ollama provider is unavailable in provider runtime configuration')
  }
  return {
    provider: ollamaProvider.id,
    model: getRecommendedModel(ollamaProvider, env),
    rationale: 'Safe default for local startup when cloud keys are missing',
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const apply = args.includes('--apply')
  const env = await loadEnv()
  const recommendation = recommendFromEnv(env)
  console.log(JSON.stringify(recommendation, null, 2))

  if (apply) {
    const profilePath = await saveProviderProfile(process.cwd(), recommendation.provider, recommendation.model)
    console.log(`Applied recommendation at ${profilePath}`)
  }
}

const isExecutedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isExecutedDirectly) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Provider recommendation failed: ${message}`)
    process.exit(1)
  })
}
