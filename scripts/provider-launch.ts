import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { getProviderById, saveProviderProfile } from '../src/services/providerRuntime.ts'

function parsePositionalProvider(): string {
  return process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'ollama'
}

function resolveLaunchModel(providerId: string, fast: boolean): string | null {
  if (providerId !== 'ollama') {
    return null
  }
  return fast ? 'llama3.2:3b' : 'llama3.2'
}

async function main(): Promise<void> {
  const providerId = parsePositionalProvider().toLowerCase()
  const fast = process.argv.includes('--fast')
  const bare = process.argv.includes('--bare')
  const provider = getProviderById(providerId)
  if (!provider) {
    throw new Error(`Unsupported provider: ${providerId}`)
  }

  const model = resolveLaunchModel(provider.id, fast) ?? provider.defaultModel
  const profilePath = await saveProviderProfile(process.cwd(), provider.id, model)

  if (bare) {
    console.log(profilePath)
    return
  }

  console.log(`Provider profile ready: ${provider.label}`)
  console.log(`model: ${model}`)
  console.log(`profile: ${profilePath}`)
  if (provider.id === 'ollama') {
    console.log('service: ensure Ollama is already running before opening the CLI')
  }
}

const isExecutedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isExecutedDirectly) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Provider launch failed: ${message}`)
    process.exit(1)
  })
}
