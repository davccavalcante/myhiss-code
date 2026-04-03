import { promises as fs } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { getProviderById, providerConfigs, type ProviderConfig } from '../src/services/providerRuntime.ts'

type DotEnvMap = Record<string, string>

type ConnectivityResult = {
  ok: boolean
  provider: string
  model: string
  latencyMs: number
  statusCode: number
  outputPreview: string
  error: string | null
}

export type ConnectivityTarget = {
  provider: ProviderConfig
  model: string
  baseUrl: string | null
  apiKey: string | null
}

export function parseFlag(name: string): string | null {
  const args = process.argv.slice(2)
  const index = args.findIndex((arg) => arg === `--${name}`)
  if (index === -1 || index + 1 >= args.length) {
    return null
  }
  return args[index + 1] ?? null
}

export function parseDotEnv(content: string): DotEnvMap {
  const env: DotEnvMap = {}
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

export async function loadEnvFromFile(): Promise<DotEnvMap> {
  let fileEnv: DotEnvMap = {}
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
  return fileEnv
}

export function readEnvValue(key: string, fallbackEnv: DotEnvMap): string | null {
  const value = process.env[key] ?? fallbackEnv[key]
  if (!value || value.length === 0) {
    return null
  }
  return value.trim()
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function extractGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return ''
  }
  const root = payload as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>
      }
    }>
  }
  const first = root.candidates?.[0]
  const firstPart = first?.content?.parts?.[0]
  return firstPart?.text ?? ''
}

function extractAnthropicText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return ''
  }
  const root = payload as {
    content?: Array<{ type?: string; text?: string }>
  }
  return (
    root.content
      ?.filter((part) => part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text?.trim() ?? '')
      .find((part) => part.length > 0) ?? ''
  )
}

function extractOpenAICompatibleText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return ''
  }
  const root = payload as {
    choices?: Array<{
      message?: { content?: string | Array<{ type?: string; text?: string }> }
    }>
  }
  const content = root.choices?.[0]?.message?.content
  if (typeof content === 'string') {
    return content.trim()
  }
  if (!Array.isArray(content)) {
    return ''
  }
  return content
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text?.trim() ?? '')
    .filter((part) => part.length > 0)
    .join('\n')
}

function extractOllamaText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return ''
  }
  const root = payload as { response?: string }
  return root.response?.trim() ?? ''
}

async function runJsonRequest(
  providerId: string,
  model: string,
  endpoint: string,
  init: RequestInit,
  extractText: (payload: unknown) => string,
): Promise<ConnectivityResult> {
  const startedAt = Date.now()
  const response = await fetch(endpoint, {
    ...init,
    signal: AbortSignal.timeout(15000),
  })
  const latencyMs = Date.now() - startedAt
  const raw = await response.text()
  let parsed: unknown = null
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = null
  }
  const outputPreview = extractText(parsed).slice(0, 140)
  if (response.ok) {
    return {
      ok: true,
      provider: providerId,
      model,
      latencyMs,
      statusCode: response.status,
      outputPreview,
      error: null,
    }
  }
  return {
    ok: false,
    provider: providerId,
    model,
    latencyMs,
    statusCode: response.status,
    outputPreview,
    error: raw.slice(0, 240),
  }
}

async function testGemini(target: ConnectivityTarget, prompt: string): Promise<ConnectivityResult> {
  if (!target.apiKey) {
    throw new Error(`Missing ${target.provider.apiKeyEnv} for ${target.provider.label} connectivity test`)
  }
  if (!target.baseUrl) {
    throw new Error(`Missing base URL for ${target.provider.label} connectivity test`)
  }
  const endpoint = `${target.baseUrl}/v1beta/models/${target.model}:generateContent`
  return runJsonRequest(
    target.provider.id,
    target.model,
    endpoint,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': target.apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          maxOutputTokens: 32,
          temperature: 0,
        },
      }),
    },
    extractGeminiText,
  )
}

async function testAnthropic(target: ConnectivityTarget, prompt: string): Promise<ConnectivityResult> {
  if (!target.apiKey) {
    throw new Error(`Missing ${target.provider.apiKeyEnv} for ${target.provider.label} connectivity test`)
  }
  if (!target.baseUrl) {
    throw new Error(`Missing base URL for ${target.provider.label} connectivity test`)
  }
  const endpoint = `${target.baseUrl}/v1/messages`
  return runJsonRequest(
    target.provider.id,
    target.model,
    endpoint,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': target.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: target.model,
        max_tokens: 32,
        temperature: 0,
        messages: [{ role: 'user', content: prompt }],
      }),
    },
    extractAnthropicText,
  )
}

async function testOpenAICompatible(target: ConnectivityTarget, prompt: string): Promise<ConnectivityResult> {
  if (!target.apiKey) {
    throw new Error(`Missing ${target.provider.apiKeyEnv} for ${target.provider.label} connectivity test`)
  }
  if (!target.baseUrl) {
    throw new Error(`Missing base URL for ${target.provider.label} connectivity test`)
  }
  const endpoint = `${target.baseUrl}/chat/completions`
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    Authorization: `Bearer ${target.apiKey}`,
  }
  if (target.provider.id === 'openrouter') {
    headers['X-Title'] = 'Myhiss Code'
  }
  return runJsonRequest(
    target.provider.id,
    target.model,
    endpoint,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: target.model,
        temperature: 0,
        max_tokens: 32,
        messages: [{ role: 'user', content: prompt }],
      }),
    },
    extractOpenAICompatibleText,
  )
}

async function testOllama(target: ConnectivityTarget, prompt: string): Promise<ConnectivityResult> {
  if (!target.baseUrl) {
    throw new Error(`Missing base URL for ${target.provider.label} connectivity test`)
  }
  const endpoint = `${target.baseUrl}/api/generate`
  return runJsonRequest(
    target.provider.id,
    target.model,
    endpoint,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: target.model,
        prompt,
        stream: false,
        options: {
          temperature: 0,
          num_predict: 32,
        },
      }),
    },
    extractOllamaText,
  )
}

export function resolveConnectivityTarget(
  requestedProvider: string | null,
  fallbackEnv: DotEnvMap,
): ConnectivityTarget {
  const providerId = (requestedProvider ?? readEnvValue('MYHISS_DEFAULT_PROVIDER', fallbackEnv) ?? 'gemini').toLowerCase()
  const provider = getProviderById(providerId)
  if (!provider) {
    throw new Error(
      `Unsupported provider for connectivity test: ${providerId}. Supported providers: ${providerConfigs.map((entry) => entry.id).join(', ')}`,
    )
  }
  const model = parseFlag('model') ?? readEnvValue(provider.modelEnv, fallbackEnv) ?? provider.defaultModel
  const configuredBaseUrl =
    parseFlag('base-url') ??
    (provider.baseUrlEnv ? readEnvValue(provider.baseUrlEnv, fallbackEnv) : null) ??
    provider.defaultBaseUrl
  return {
    provider,
    model,
    baseUrl: configuredBaseUrl ? trimTrailingSlash(configuredBaseUrl) : null,
    apiKey: provider.apiKeyEnv ? readEnvValue(provider.apiKeyEnv, fallbackEnv) : null,
  }
}

export async function runConnectivityCheck(target: ConnectivityTarget, prompt: string): Promise<ConnectivityResult> {
  if (target.provider.kind === 'gemini') {
    return testGemini(target, prompt)
  }
  if (target.provider.kind === 'anthropic') {
    return testAnthropic(target, prompt)
  }
  if (target.provider.kind === 'openai-compatible') {
    return testOpenAICompatible(target, prompt)
  }
  if (target.provider.kind === 'ollama') {
    return testOllama(target, prompt)
  }
  throw new Error(`Unsupported provider kind for connectivity test: ${target.provider.kind}`)
}

async function main(): Promise<void> {
  const fileEnv = await loadEnvFromFile()
  const provider = parseFlag('provider')
  const prompt = parseFlag('prompt') ?? 'Return only: pong'
  const asJson = process.argv.includes('--json')
  const target = resolveConnectivityTarget(provider, fileEnv)
  const result = await runConnectivityCheck(target, prompt)
  if (asJson) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    console.log(`provider: ${result.provider}`)
    console.log(`model: ${result.model}`)
    console.log(`ok: ${result.ok}`)
    console.log(`status: ${result.statusCode}`)
    console.log(`latencyMs: ${result.latencyMs}`)
    console.log(`outputPreview: ${result.outputPreview || '(empty)'}`)
    if (result.error) {
      console.log(`error: ${result.error}`)
    }
  }

  if (!result.ok) {
    process.exit(1)
  }
}

const isExecutedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isExecutedDirectly) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Provider connectivity test failed: ${message}`)
    process.exit(1)
  })
}
