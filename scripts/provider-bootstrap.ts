import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getProviderById, saveProviderProfile } from '../src/services/providerRuntime.ts'

function parseFlag(name: string): string | null {
  const args = process.argv.slice(2)
  const index = args.findIndex((arg: string) => arg === `--${name}`)
  if (index === -1 || index + 1 >= args.length) {
    return null
  }
  return args[index + 1] ?? null
}

async function main(): Promise<void> {
  const providerId = (parseFlag('provider') ?? 'ollama').toLowerCase()
  const provider = getProviderById(providerId)
  if (!provider) {
    throw new Error(`Unsupported provider: ${providerId}`)
  }
  const model = parseFlag('model') ?? provider.defaultModel
  const profilePath = await saveProviderProfile(process.cwd(), provider.id, model)
  console.log(`Provider profile initialized at ${profilePath}`)
}

const isExecutedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isExecutedDirectly) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Provider bootstrap failed: ${message}`)
    process.exit(1)
  })
}
