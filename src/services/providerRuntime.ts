import { promises as fs } from 'node:fs'
import { join } from 'node:path'

export type ProviderKind = 'anthropic' | 'gemini' | 'openai-compatible' | 'ollama'

export type ProviderConfig = {
    id: string
    label: string
    apiKeyEnv: string | null
    modelEnv: string
    baseUrlEnv: string | null
    defaultBaseUrl: string | null
    defaultModel: string
    local: boolean
    kind: ProviderKind
}

export type LocalCredentialStore = {
    updatedAt: string
    providers: Record<string, { apiKey: string; updatedAt: string }>
}

export type ProviderCredentialResolution = {
    apiKey: string | null
    source: 'env' | 'local' | 'none'
}

export type ProviderProfile = {
    provider: string
    model: string
    updatedAt: string
}

export type StartupProviderEnvResolution = {
    env: Record<string, string>
    source: 'explicit-process-env' | 'provider-profile' | 'project-defaults'
    profile: ProviderProfile | null
}

export type ProviderSession = {
    provider: ProviderConfig
    model: string
    baseUrl: string | null
    apiKey: string | null
    credentialSource: ProviderCredentialResolution['source']
    validationError: string | null
}

export type DoctorProviderStatus = {
    id: string
    label: string
    local: boolean
    model: string
    baseUrl: string | null
    credentialSource: ProviderCredentialResolution['source']
    ready: boolean
    validationError: string | null
}

export type ProviderRequestDraft = {
    relativePath: string
    content: string
}

export type ProviderReferencedFile = {
    relativePath: string
    content: string
    truncated: boolean
}

export type ProviderRequestContext = {
    workspacePath: string
    approvalMode: string
    workspaceSummary: string
    pendingDraft: ProviderRequestDraft | null
    recentDraft: ProviderRequestDraft | null
    referencedFile: ProviderReferencedFile | null
}

export const providerConfigs: ProviderConfig[] = [
    {
        id: 'claude',
        label: 'Anthropic Claude',
        apiKeyEnv: 'ANTHROPIC_API_KEY',
        modelEnv: 'ANTHROPIC_MODEL',
        baseUrlEnv: 'ANTHROPIC_BASE_URL',
        defaultBaseUrl: 'https://api.anthropic.com',
        defaultModel: 'claude-sonnet-4-6',
        local: false,
        kind: 'anthropic',
    },
    {
        id: 'grok',
        label: 'xAI Grok',
        apiKeyEnv: 'XAI_API_KEY',
        modelEnv: 'XAI_MODEL',
        baseUrlEnv: 'XAI_BASE_URL',
        defaultBaseUrl: 'https://api.x.ai/v1',
        defaultModel: 'grok-2',
        local: false,
        kind: 'openai-compatible',
    },
    {
        id: 'gemini',
        label: 'Google Gemini',
        apiKeyEnv: 'GOOGLE_API_KEY',
        modelEnv: 'GEMINI_MODEL',
        baseUrlEnv: 'GEMINI_BASE_URL',
        defaultBaseUrl: 'https://generativelanguage.googleapis.com',
        defaultModel: 'gemini-2.5-flash',
        local: false,
        kind: 'gemini',
    },
    {
        id: 'openai',
        label: 'OpenAI ChatGPT',
        apiKeyEnv: 'OPENAI_API_KEY',
        modelEnv: 'OPENAI_MODEL',
        baseUrlEnv: 'OPENAI_BASE_URL',
        defaultBaseUrl: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4o',
        local: false,
        kind: 'openai-compatible',
    },
    {
        id: 'deepseek',
        label: 'DeepSeek',
        apiKeyEnv: 'DEEPSEEK_API_KEY',
        modelEnv: 'DEEPSEEK_MODEL',
        baseUrlEnv: 'DEEPSEEK_BASE_URL',
        defaultBaseUrl: 'https://api.deepseek.com',
        defaultModel: 'deepseek-chat',
        local: false,
        kind: 'openai-compatible',
    },
    {
        id: 'groq',
        label: 'Groq',
        apiKeyEnv: 'GROQ_API_KEY',
        modelEnv: 'GROQ_MODEL',
        baseUrlEnv: 'GROQ_BASE_URL',
        defaultBaseUrl: 'https://api.groq.com/openai/v1',
        defaultModel: 'llama-3.3-70b-versatile',
        local: false,
        kind: 'openai-compatible',
    },
    {
        id: 'mistral',
        label: 'Mistral AI',
        apiKeyEnv: 'MISTRAL_API_KEY',
        modelEnv: 'MISTRAL_MODEL',
        baseUrlEnv: 'MISTRAL_BASE_URL',
        defaultBaseUrl: 'https://api.mistral.ai/v1',
        defaultModel: 'mistral-large-latest',
        local: false,
        kind: 'openai-compatible',
    },
    {
        id: 'openrouter',
        label: 'OpenRouter',
        apiKeyEnv: 'OPENROUTER_API_KEY',
        modelEnv: 'OPENROUTER_MODEL',
        baseUrlEnv: 'OPENROUTER_BASE_URL',
        defaultBaseUrl: 'https://openrouter.ai/api/v1',
        defaultModel: 'anthropic/claude-sonnet-4.6',
        local: false,
        kind: 'openai-compatible',
    },
    {
        id: 'ollama',
        label: 'Ollama Local',
        apiKeyEnv: null,
        modelEnv: 'OLLAMA_MODEL',
        baseUrlEnv: 'OLLAMA_BASE_URL',
        defaultBaseUrl: 'http://localhost:11434',
        defaultModel: 'llama3.2',
        local: true,
        kind: 'ollama',
    },
]

const localStateDirname = '.myhiss'
const localCredentialFilename = 'credentials.json'
const providerProfileFilename = 'provider-profile.json'
const legacyLocalCredentialFilename = '.myhiss.credentials.json'
const legacyProviderProfileFilename = '.myhiss.provider-profile.json'

function normalizeConfigValue(value: string | undefined | null): string {
    return value?.trim() ?? ''
}

function trimTrailingSlash(value: string): string {
    return value.replace(/\/+$/, '')
}

function getProviderModel(env: Record<string, string>, provider: ProviderConfig): string {
    return (
        normalizeConfigValue(env.MYHISS_MODEL_OVERRIDE) ||
        normalizeConfigValue(env[provider.modelEnv]) ||
        provider.defaultModel
    )
}

function getProviderBaseUrl(env: Record<string, string>, provider: ProviderConfig): string | null {
    if (!provider.baseUrlEnv && !provider.defaultBaseUrl) {
        return null
    }
    const configured = provider.baseUrlEnv ? normalizeConfigValue(env[provider.baseUrlEnv]) : ''
    const resolved = configured || provider.defaultBaseUrl || ''
    return resolved.length > 0 ? trimTrailingSlash(resolved) : null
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

function buildProviderSystemInstruction(): string {
    return [
        'You are Myhiss, a terminal-native software engineering assistant.',
        'Reply in the same language as the user request.',
        'Stay grounded in the current workspace, referenced files, and session context.',
        'Do not claim to have edited files, executed commands, or validated results unless the CLI review or apply flow actually performs those steps.',
        'When the best next action is to prepare a workspace file write, include exactly one XML block in this format: <myhiss-write-file path="relative/path.ext">FULL FILE CONTENT</myhiss-write-file>.',
        'Reuse the pending draft or recent draft when the user refers to previous work.',
        'If the workspace context is insufficient, say exactly what is missing instead of inventing details.',
        'Keep code complete and production-ready.',
    ].join(' ')
}

function buildProviderUserPrompt(prompt: string, sessionContext: ProviderRequestContext): string {
    const pendingDraftSection = sessionContext.pendingDraft
        ? [
            `<pending-draft path="${sessionContext.pendingDraft.relativePath}">`,
            sessionContext.pendingDraft.content,
            '</pending-draft>',
        ].join('\n')
        : '<pending-draft path="" />'
    const recentDraftSection = sessionContext.recentDraft
        ? [
            `<recent-draft path="${sessionContext.recentDraft.relativePath}">`,
            sessionContext.recentDraft.content,
            '</recent-draft>',
        ].join('\n')
        : '<recent-draft path="" />'
    const referencedFileSection = sessionContext.referencedFile
        ? [
            `<workspace-file path="${sessionContext.referencedFile.relativePath}" truncated="${sessionContext.referencedFile.truncated ? 'true' : 'false'}">`,
            sessionContext.referencedFile.content,
            '</workspace-file>',
        ].join('\n')
        : '<workspace-file path="" />'
    return [
        '<myhiss-session>',
        `<workspace>${sessionContext.workspacePath}</workspace>`,
        `<approval-mode>${sessionContext.approvalMode}</approval-mode>`,
        '<workspace-summary>',
        sessionContext.workspaceSummary,
        '</workspace-summary>',
        referencedFileSection,
        pendingDraftSection,
        recentDraftSection,
        '</myhiss-session>',
        '<user-request>',
        prompt,
        '</user-request>',
    ].join('\n')
}

function extractOpenAICompatibleText(payload: unknown): string | null {
    const root = payload as {
        choices?: Array<{
            message?: { content?: string | Array<{ type?: string; text?: string }> }
        }>
    }
    const content = root.choices?.[0]?.message?.content
    if (typeof content === 'string' && content.trim().length > 0) {
        return content.trim()
    }
    if (Array.isArray(content)) {
        const text = content
            .filter((part) => part?.type === 'text' && typeof part.text === 'string')
            .map((part) => part.text?.trim() ?? '')
            .filter((part) => part.length > 0)
            .join('\n')
        return text.length > 0 ? text : null
    }
    return null
}

async function generateOpenAICompatibleResponse(
    providerSession: ProviderSession,
    prompt: string,
    sessionContext: ProviderRequestContext,
): Promise<string> {
    if (!providerSession.apiKey) {
        throw new Error(`${providerSession.provider.apiKeyEnv ?? 'API key'} is missing for ${providerSession.provider.label}.`)
    }
    if (!providerSession.baseUrl) {
        throw new Error(`Base URL is missing for ${providerSession.provider.label}.`)
    }
    const endpoint = `${providerSession.baseUrl}/chat/completions`
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${providerSession.apiKey}`,
    }
    if (providerSession.provider.id === 'openrouter') {
        headers['X-Title'] = 'Myhiss Code'
    }
    const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            model: providerSession.model,
            temperature: 0.2,
            messages: [
                {
                    role: 'system',
                    content: buildProviderSystemInstruction(),
                },
                {
                    role: 'user',
                    content: buildProviderUserPrompt(prompt, sessionContext),
                },
            ],
        }),
    })
    const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string } | { error?: { message?: string } }
    }
    if (!response.ok) {
        const message =
            payload.error && 'message' in payload.error
                ? payload.error.message
                : payload.error && 'error' in payload.error
                    ? payload.error.error?.message
                    : undefined
        throw new Error(message || `${providerSession.provider.label} HTTP ${response.status}`)
    }
    const text = extractOpenAICompatibleText(payload)
    if (!text) {
        throw new Error(`${providerSession.provider.label} returned no useful text.`)
    }
    return text
}

async function generateGeminiResponse(
    apiKey: string,
    model: string,
    prompt: string,
    sessionContext: ProviderRequestContext,
    baseUrl: string,
): Promise<string> {
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            systemInstruction: {
                parts: [
                    {
                        text: buildProviderSystemInstruction(),
                    },
                ],
            },
            contents: [
                {
                    role: 'user',
                    parts: [{ text: buildProviderUserPrompt(prompt, sessionContext) }],
                },
            ],
            generationConfig: {
                temperature: 0.2,
            },
        }),
    })
    const payload = (await response.json().catch(() => ({}))) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        error?: { message?: string }
    }
    if (!response.ok) {
        const errorMessage = payload.error?.message || `Gemini HTTP ${response.status}`
        throw new Error(errorMessage)
    }
    const firstText = payload.candidates?.[0]?.content?.parts?.find((part) => typeof part.text === 'string')?.text?.trim()
    if (!firstText || firstText.length === 0) {
        throw new Error('Gemini returned no useful text.')
    }
    return firstText
}

async function generateAnthropicResponse(
    providerSession: ProviderSession,
    prompt: string,
    sessionContext: ProviderRequestContext,
): Promise<string> {
    if (!providerSession.apiKey) {
        throw new Error(`${providerSession.provider.apiKeyEnv ?? 'API key'} is missing for ${providerSession.provider.label}.`)
    }
    if (!providerSession.baseUrl) {
        throw new Error(`Base URL is missing for ${providerSession.provider.label}.`)
    }
    const endpoint = `${providerSession.baseUrl}/v1/messages`
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'anthropic-version': '2023-06-01',
            'x-api-key': providerSession.apiKey,
        },
        body: JSON.stringify({
            model: providerSession.model,
            max_tokens: 2048,
            temperature: 0.2,
            system: buildProviderSystemInstruction(),
            messages: [
                {
                    role: 'user',
                    content: buildProviderUserPrompt(prompt, sessionContext),
                },
            ],
        }),
    })
    const payload = (await response.json().catch(() => ({}))) as {
        content?: Array<{ type?: string; text?: string }>
        error?: { message?: string }
    }
    if (!response.ok) {
        throw new Error(payload.error?.message || `Anthropic HTTP ${response.status}`)
    }
    const text = payload.content
        ?.filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text?.trim() ?? '')
        .filter((part) => part.length > 0)
        .join('\n')
        .trim()
    if (!text || text.length === 0) {
        throw new Error('Anthropic returned no useful text.')
    }
    return text
}

async function generateOllamaResponse(
    providerSession: ProviderSession,
    prompt: string,
    sessionContext: ProviderRequestContext,
): Promise<string> {
    if (!providerSession.baseUrl) {
        throw new Error('OLLAMA_BASE_URL is missing for the Ollama provider.')
    }
    const endpoint = `${providerSession.baseUrl}/api/chat`
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model: providerSession.model,
            stream: false,
            messages: [
                {
                    role: 'system',
                    content: buildProviderSystemInstruction(),
                },
                {
                    role: 'user',
                    content: buildProviderUserPrompt(prompt, sessionContext),
                },
            ],
        }),
    })
    const payload = (await response.json().catch(() => ({}))) as {
        message?: { content?: string }
        error?: string
    }
    if (!response.ok) {
        throw new Error(payload.error || `Ollama HTTP ${response.status}`)
    }
    const text = payload.message?.content?.trim()
    if (!text || text.length === 0) {
        throw new Error('Ollama returned no useful text.')
    }
    return text
}

export function getProviderById(providerId: string): ProviderConfig | undefined {
    return providerConfigs.find((provider) => provider.id === providerId)
}

export function getConfiguredDefaultProviderId(env: Record<string, string>): string {
    return normalizeConfigValue(env.MYHISS_DEFAULT_PROVIDER) || 'claude'
}

export function getDefaultProviderValidationError(env: Record<string, string>): string | null {
    const defaultProviderId = getConfiguredDefaultProviderId(env)
    if (getProviderById(defaultProviderId)) {
        return null
    }
    return `MYHISS_DEFAULT_PROVIDER references an unknown provider: ${defaultProviderId}.`
}

export function getCredentialStorePath(cwd: string): string {
    return join(cwd, localStateDirname, localCredentialFilename)
}

export function getProviderProfilePath(cwd: string): string {
    return join(cwd, localStateDirname, providerProfileFilename)
}

function getLegacyCredentialStorePath(cwd: string): string {
    return join(cwd, legacyLocalCredentialFilename)
}

function getLegacyProviderProfilePath(cwd: string): string {
    return join(cwd, legacyProviderProfileFilename)
}

async function readTextFileWithFallback(primaryPath: string, fallbackPath: string): Promise<string | null> {
    try {
        return await fs.readFile(primaryPath, 'utf8')
    } catch {
        try {
            return await fs.readFile(fallbackPath, 'utf8')
        } catch {
            return null
        }
    }
}

export async function readCredentialStore(cwd: string): Promise<LocalCredentialStore> {
    try {
        const raw = await readTextFileWithFallback(getCredentialStorePath(cwd), getLegacyCredentialStorePath(cwd))
        if (!raw) {
            throw new Error('credential store not found')
        }
        const parsed = JSON.parse(raw) as Partial<LocalCredentialStore>
        return {
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
            providers: typeof parsed.providers === 'object' && parsed.providers ? parsed.providers : {},
        }
    } catch {
        return {
            updatedAt: new Date(0).toISOString(),
            providers: {},
        }
    }
}

export async function readProviderProfile(cwd: string): Promise<ProviderProfile | null> {
    try {
        const raw = await readTextFileWithFallback(getProviderProfilePath(cwd), getLegacyProviderProfilePath(cwd))
        if (!raw) {
            return null
        }
        const parsed = JSON.parse(raw) as Partial<ProviderProfile>
        if (typeof parsed.provider !== 'string' || typeof parsed.model !== 'string') {
            return null
        }
        return {
            provider: parsed.provider,
            model: parsed.model,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
        }
    } catch {
        return null
    }
}

async function writeCredentialStore(cwd: string, store: LocalCredentialStore): Promise<string> {
    const credentialStorePath = getCredentialStorePath(cwd)
    await fs.mkdir(join(cwd, localStateDirname), { recursive: true })
    await fs.writeFile(credentialStorePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8')
    try {
        await fs.chmod(credentialStorePath, 0o600)
    } catch {
        return credentialStorePath
    }
    return credentialStorePath
}

async function writeProviderProfile(cwd: string, profile: ProviderProfile): Promise<string> {
    const profilePath = getProviderProfilePath(cwd)
    await fs.mkdir(join(cwd, localStateDirname), { recursive: true })
    await fs.writeFile(profilePath, `${JSON.stringify(profile, null, 2)}\n`, 'utf8')
    try {
        await fs.chmod(profilePath, 0o600)
    } catch {
        return profilePath
    }
    return profilePath
}

export async function saveProviderCredential(cwd: string, providerId: string, apiKey: string): Promise<string> {
    const currentStore = await readCredentialStore(cwd)
    const nextStore: LocalCredentialStore = {
        ...currentStore,
        updatedAt: new Date().toISOString(),
        providers: {
            ...currentStore.providers,
            [providerId]: {
                apiKey,
                updatedAt: new Date().toISOString(),
            },
        },
    }
    return writeCredentialStore(cwd, nextStore)
}

export async function saveProviderProfile(cwd: string, providerId: string, model: string): Promise<string> {
    return writeProviderProfile(cwd, {
        provider: providerId,
        model,
        updatedAt: new Date().toISOString(),
    })
}

export async function buildStartupProviderEnv(
    env: Record<string, string>,
    cwd: string,
    processEnv: NodeJS.ProcessEnv = process.env,
): Promise<StartupProviderEnvResolution> {
    const nextEnv = { ...env }
    if (
        normalizeConfigValue(processEnv.MYHISS_DEFAULT_PROVIDER).length > 0 ||
        normalizeConfigValue(processEnv.MYHISS_MODEL_OVERRIDE).length > 0
    ) {
        return {
            env: nextEnv,
            source: 'explicit-process-env',
            profile: null,
        }
    }
    const profile = await readProviderProfile(cwd)
    if (!profile) {
        return {
            env: nextEnv,
            source: 'project-defaults',
            profile: null,
        }
    }
    const provider = getProviderById(profile.provider)
    if (!provider) {
        return {
            env: nextEnv,
            source: 'project-defaults',
            profile: null,
        }
    }
    nextEnv.MYHISS_DEFAULT_PROVIDER = provider.id
    nextEnv.MYHISS_MODEL_OVERRIDE = profile.model
    nextEnv[provider.modelEnv] = profile.model
    return {
        env: nextEnv,
        source: 'provider-profile',
        profile,
    }
}

export async function resolveProviderCredential(
    env: Record<string, string>,
    cwd: string,
    provider: ProviderConfig,
): Promise<ProviderCredentialResolution> {
    if (provider.local || !provider.apiKeyEnv) {
        return { apiKey: null, source: 'none' }
    }
    const envApiKey = env[provider.apiKeyEnv]
    if (envApiKey && envApiKey.length > 0 && !isPlaceholderSecret(envApiKey)) {
        return { apiKey: envApiKey, source: 'env' }
    }
    const credentialStore = await readCredentialStore(cwd)
    const localCredential = credentialStore.providers[provider.id]?.apiKey
    if (localCredential && localCredential.length > 0 && !isPlaceholderSecret(localCredential)) {
        return { apiKey: localCredential, source: 'local' }
    }
    if (envApiKey && envApiKey.length > 0) {
        return { apiKey: envApiKey, source: 'env' }
    }
    if (localCredential && localCredential.length > 0) {
        return { apiKey: localCredential, source: 'local' }
    }
    return { apiKey: null, source: 'none' }
}

export async function resolveProviderSession(
    env: Record<string, string>,
    cwd: string,
    provider: ProviderConfig,
): Promise<ProviderSession> {
    const model = getProviderModel(env, provider)
    const baseUrl = getProviderBaseUrl(env, provider)
    if (provider.local || !provider.apiKeyEnv) {
        return {
            provider,
            model,
            baseUrl,
            apiKey: null,
            credentialSource: 'none',
            validationError: null,
        }
    }
    const resolvedCredential = await resolveProviderCredential(env, cwd, provider)
    if (!resolvedCredential.apiKey) {
        return {
            provider,
            model,
            baseUrl,
            apiKey: null,
            credentialSource: resolvedCredential.source,
            validationError: `${provider.apiKeyEnv} is required for ${provider.label}.`,
        }
    }
    if (isPlaceholderSecret(resolvedCredential.apiKey)) {
        return {
            provider,
            model,
            baseUrl,
            apiKey: resolvedCredential.apiKey,
            credentialSource: resolvedCredential.source,
            validationError: `Invalid ${provider.apiKeyEnv}: placeholder value detected for ${provider.label}.`,
        }
    }
    return {
        provider,
        model,
        baseUrl,
        apiKey: resolvedCredential.apiKey,
        credentialSource: resolvedCredential.source,
        validationError: null,
    }
}

export async function generateAssistantResponse(
    providerSession: ProviderSession,
    prompt: string,
    sessionContext: ProviderRequestContext,
): Promise<string> {
    if (providerSession.provider.kind === 'gemini') {
        if (!providerSession.apiKey) {
            throw new Error('GOOGLE_API_KEY is missing for the Gemini provider.')
        }
        return generateGeminiResponse(
            providerSession.apiKey,
            providerSession.model,
            prompt,
            sessionContext,
            providerSession.baseUrl ?? 'https://generativelanguage.googleapis.com',
        )
    }
    if (providerSession.provider.kind === 'anthropic') {
        return generateAnthropicResponse(providerSession, prompt, sessionContext)
    }
    if (providerSession.provider.kind === 'ollama') {
        return generateOllamaResponse(providerSession, prompt, sessionContext)
    }
    if (providerSession.provider.kind === 'openai-compatible') {
        return generateOpenAICompatibleResponse(providerSession, prompt, sessionContext)
    }
    throw new Error(`Unsupported provider runtime: ${providerSession.provider.id}`)
}
