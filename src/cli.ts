import { Command } from 'commander'
import { promises as fs } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { clearScreenDown, cursorTo, emitKeypressEvents, moveCursor } from 'node:readline'
import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import {
    type DoctorProviderStatus,
    type ProviderConfig,
    type ProviderReferencedFile,
    type StartupProviderEnvResolution,
    buildStartupProviderEnv,
    generateAssistantResponse,
    getConfiguredDefaultProviderId,
    getCredentialStorePath,
    getDefaultProviderValidationError,
    getProviderById,
    getProviderProfilePath,
    providerConfigs,
    readCredentialStore,
    resolveProviderSession,
    saveProviderCredential,
    saveProviderProfile
} from './services/providerRuntime.js'

type Theme = 'dark' | 'light' | 'system'
type ApprovalMode = 'read-only' | 'ask-before-write' | 'auto-approve'
type SessionState =
    | 'boot'
    | 'onboarding'
    | 'needs-input'
    | 'ready'
    | 'planning'
    | 'reviewing'
    | 'applying'
    | 'success'
    | 'completed'
    | 'error'

type LocalProfile = {
    theme: Theme
    provider: string
    model: string
    approvalMode: ApprovalMode
    updatedAt: string
    lastTask?: {
        category: string
        wordCount: number
        status: 'planned' | 'applied' | 'rejected' | 'revised'
        updatedAt: string
    }
}

type CredentialStatusSource = 'env' | 'local' | 'prompt' | 'none'
type ResolvedProviderSession = Awaited<ReturnType<typeof resolveProviderSession>>

type DoctorReport = {
    ok: boolean
    nodeVersion: string
    cwd: string
    rootDir: string
    profilePath: string
    profileExists: boolean
    providerProfilePath: string
    providerProfileExists: boolean
    credentialStorePath: string
    credentialStoreExists: boolean
    credentialedProviders: string[]
    defaultProvider: string
    startupProviderSource: string
    availableProviders: string[]
    defaultProviderValidationError: string | null
    missingApiKeyProviders: string[]
    providerStatuses: DoctorProviderStatus[]
}

type LoadedProjectEnv = {
    fileEnv: Record<string, string>
    processEnv: Record<string, string>
    mergedEnv: Record<string, string>
}

const referencedFileCharacterLimit = 12000
const localStateDirname = '.myhiss'
const legacyLocalProfileFilename = '.myhiss.profile.json'

function parseDotEnv(content: string): Record<string, string> {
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

async function loadProjectEnv(rootDir: string): Promise<LoadedProjectEnv> {
    const envFilenames = ['.env.local', '.env']
    let fileEnv: Record<string, string> = {}
    for (const filename of envFilenames) {
        try {
            const content = await fs.readFile(join(rootDir, filename), 'utf8')
            fileEnv = {
                ...fileEnv,
                ...parseDotEnv(content),
            }
        } catch {
            continue
        }
    }

    const processEnv = Object.entries(process.env).reduce<Record<string, string>>((acc, [key, value]) => {
        if (typeof value === 'string') {
            acc[key] = value
        }
        return acc
    }, {})

    return {
        fileEnv,
        processEnv,
        mergedEnv: {
            ...fileEnv,
            ...processEnv,
        },
    }
}

function buildProviderSelectionEnv(
    baseEnv: Record<string, string>,
    startupProviderResolution: StartupProviderEnvResolution,
    provider: ProviderConfig,
): Record<string, string> {
    if (startupProviderResolution.source === 'explicit-process-env') {
        return { ...startupProviderResolution.env }
    }
    if (startupProviderResolution.source === 'provider-profile' && startupProviderResolution.profile?.provider === provider.id) {
        return {
            ...baseEnv,
            MYHISS_DEFAULT_PROVIDER: provider.id,
            [provider.modelEnv]: startupProviderResolution.profile.model,
        }
    }
    return { ...baseEnv }
}

function getRootDir(): string {
    return resolve(process.cwd())
}

async function getPackageVersion(rootDir: string): Promise<string> {
    try {
        const packageJsonPath = join(rootDir, 'package.json')
        const packageJsonRaw = await fs.readFile(packageJsonPath, 'utf8')
        const packageJson = JSON.parse(packageJsonRaw) as { version?: string }
        return packageJson.version ?? '0.0.0'
    } catch {
        return '0.0.0'
    }
}

function printWelcome(): void {
    const lines = [
        '',
        'myhiss',
        'Welcome to Myhiss Python Code',
        '',
    ]
    for (const line of lines) {
        console.log(line)
    }
}

function printState(state: SessionState): void {
    console.log(`[state:${state}]`)
}

let scriptedInputQueue: string[] = []
let scriptedInputBuffer = ''
let scriptedInputEnded = false
let scriptedInputInitialized = false
const scriptedInputResolvers: Array<(value: string | null) => void> = []

function flushScriptedInputLine(line: string): void {
    const resolver = scriptedInputResolvers.shift()
    if (resolver) {
        resolver(line)
        if (scriptedInputResolvers.length === 0) {
            process.stdin.pause()
        }
        return
    }
    scriptedInputQueue.push(line)
    process.stdin.pause()
}

function flushPendingScriptedInputResolvers(): void {
    while (scriptedInputResolvers.length > 0) {
        const resolver = scriptedInputResolvers.shift()
        resolver?.(null)
    }
}

function initializeScriptedInputReader(): void {
    if (scriptedInputInitialized || process.stdin.isTTY) {
        return
    }
    scriptedInputInitialized = true
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk: string | Buffer) => {
        scriptedInputBuffer += String(chunk).replaceAll('\r\n', '\n')
        let newlineIndex = scriptedInputBuffer.indexOf('\n')
        while (newlineIndex >= 0) {
            const line = scriptedInputBuffer.slice(0, newlineIndex)
            scriptedInputBuffer = scriptedInputBuffer.slice(newlineIndex + 1)
            flushScriptedInputLine(line)
            newlineIndex = scriptedInputBuffer.indexOf('\n')
        }
    })
    process.stdin.on('end', () => {
        scriptedInputEnded = true
        if (scriptedInputBuffer.length > 0) {
            flushScriptedInputLine(scriptedInputBuffer)
            scriptedInputBuffer = ''
        }
        flushPendingScriptedInputResolvers()
    })
}

async function readScriptedAnswer(prompt: string, options: { echo?: boolean } = {}): Promise<string | null> {
    if (process.stdin.isTTY) {
        return null
    }
    initializeScriptedInputReader()
    process.stdout.write(prompt)
    const answer =
        scriptedInputQueue.length > 0
            ? scriptedInputQueue.shift() ?? null
            : scriptedInputEnded
                ? null
                : await new Promise<string | null>((resolve) => {
                    process.stdin.resume()
                    scriptedInputResolvers.push(resolve)
                })
    if (typeof answer === 'string') {
        process.stdout.write(options.echo === false ? '\n' : `${answer}\n`)
        return answer
    }
    process.stdout.write('\n')
    return null
}

async function askChoice(
    question: string,
    options: string[],
    defaultIndex: number,
): Promise<number> {
    if (!process.stdin.isTTY) {
        console.log(question)
        options.forEach((option, index) => {
            const marker = index === defaultIndex ? '*' : ' '
            console.log(`${marker} ${index + 1}. ${option}`)
        })
        const answer = await readScriptedAnswer(`Select [${defaultIndex + 1}]: `)
        const parsed = Number.parseInt(answer?.trim() ?? '', 10)
        if (Number.isNaN(parsed) || parsed < 1 || parsed > options.length) {
            return defaultIndex
        }
        return parsed - 1
    }
    const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
    })

    try {
        console.log(question)
        options.forEach((option, index) => {
            const marker = index === defaultIndex ? '*' : ' '
            console.log(`${marker} ${index + 1}. ${option}`)
        })
        const answer = await rl.question(`Select [${defaultIndex + 1}]: `)
        const parsed = Number.parseInt(answer.trim(), 10)
        if (Number.isNaN(parsed) || parsed < 1 || parsed > options.length) {
            return defaultIndex
        }
        return parsed - 1
    } finally {
        rl.close()
    }
}

async function askInput(question: string): Promise<string> {
    const scriptedAnswer = await readScriptedAnswer(question)
    if (scriptedAnswer !== null) {
        return scriptedAnswer.trim()
    }
    const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
    })
    try {
        return (await rl.question(question)).trim()
    } finally {
        rl.close()
    }
}

async function askInputWithDefault(question: string, defaultValue: string): Promise<string> {
    const suffix = defaultValue.length > 0 ? ` [${defaultValue}]` : ''
    const value = await askInput(`${question}${suffix}: `)
    return value.length > 0 ? value : defaultValue
}

async function askSecret(question: string): Promise<string> {
    const scriptedAnswer = await readScriptedAnswer(question, { echo: false })
    if (scriptedAnswer !== null) {
        return scriptedAnswer.trim()
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== 'function') {
        return askInput(question)
    }
    return new Promise<string>((resolve) => {
        const stdin = process.stdin
        const stdout = process.stdout
        const previousRawMode = Boolean(stdin.isRaw)
        let value = ''
        let settled = false
        const cleanup = () => {
            stdin.removeListener('keypress', onKeyPress)
            if (typeof stdin.setRawMode === 'function') {
                stdin.setRawMode(previousRawMode)
            }
            stdout.write('\n')
        }
        const finish = (nextValue: string) => {
            if (settled) {
                return
            }
            settled = true
            cleanup()
            resolve(nextValue.trim())
        }
        const onKeyPress = (input: string, key: { name?: string; ctrl?: boolean }) => {
            if (key.ctrl && key.name === 'c') {
                finish(value)
                process.kill(process.pid, 'SIGINT')
                return
            }
            if (key.name === 'return' || key.name === 'enter') {
                finish(value)
                return
            }
            if (key.name === 'backspace') {
                value = value.slice(0, -1)
                return
            }
            if (!key.ctrl && input.length > 0) {
                value += input
            }
        }
        emitKeypressEvents(stdin)
        stdin.on('keypress', onKeyPress)
        stdin.setRawMode(true)
        stdin.resume()
        stdout.write(question)
    })
}

async function askChoiceWithArrows(
    question: string,
    options: string[],
    defaultIndex: number,
): Promise<number> {
    if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== 'function') {
        return askChoice(question, options, defaultIndex)
    }
    return new Promise<number>((resolve) => {
        const stdin = process.stdin
        const stdout = process.stdout
        const initialIndex = Math.min(Math.max(defaultIndex, 0), options.length - 1)
        let selectedIndex = initialIndex
        let settled = false
        const previousRawMode = Boolean(stdin.isRaw)
        let renderedLineCount = 0
        const render = () => {
            if (renderedLineCount > 0) {
                moveCursor(stdout, 0, -renderedLineCount)
            }
            cursorTo(stdout, 0)
            clearScreenDown(stdout)
            stdout.write(`${question}\n`)
            options.forEach((option, index) => {
                const marker = index === selectedIndex ? '*' : ' '
                stdout.write(`${marker} ${index + 1}. ${option}\n`)
            })
            stdout.write('Use ↑/↓ and Enter to confirm.\n')
            renderedLineCount = options.length + 2
        }
        const cleanup = () => {
            stdin.removeListener('keypress', onKeyPress)
            if (typeof stdin.setRawMode === 'function') {
                stdin.setRawMode(previousRawMode)
            }
            stdout.write('\n')
        }
        const finish = (index: number) => {
            if (settled) {
                return
            }
            settled = true
            cleanup()
            resolve(index)
        }
        const onKeyPress = (input: string, key: { name?: string; ctrl?: boolean }) => {
            if (key.ctrl && key.name === 'c') {
                finish(selectedIndex)
                process.kill(process.pid, 'SIGINT')
                return
            }
            if (key.name === 'up') {
                selectedIndex = selectedIndex === 0 ? options.length - 1 : selectedIndex - 1
                render()
                return
            }
            if (key.name === 'down') {
                selectedIndex = selectedIndex === options.length - 1 ? 0 : selectedIndex + 1
                render()
                return
            }
            if (key.name === 'return' || key.name === 'enter') {
                finish(selectedIndex)
                return
            }
            const numeric = Number.parseInt(input, 10)
            if (!Number.isNaN(numeric) && numeric >= 1 && numeric <= options.length) {
                selectedIndex = numeric - 1
                render()
            }
        }
        emitKeypressEvents(stdin)
        stdin.on('keypress', onKeyPress)
        stdin.setRawMode(true)
        stdin.resume()
        render()
    })
}

async function writeLocalProfile(profilePath: string, profile: LocalProfile): Promise<string> {
    await fs.mkdir(dirname(profilePath), { recursive: true })
    await fs.writeFile(profilePath, `${JSON.stringify(profile, null, 2)}\n`, 'utf8')
    try {
        await fs.chmod(profilePath, 0o600)
    } catch {
        return profilePath
    }
    return profilePath
}

async function saveLocalProfile(cwd: string, profile: LocalProfile): Promise<string> {
    const profilePath = getLocalProfilePath(cwd)
    await fs.mkdir(join(cwd, localStateDirname), { recursive: true })
    return writeLocalProfile(profilePath, profile)
}

async function readLocalProfile(profilePath: string): Promise<LocalProfile | null> {
    try {
        const content = await fs.readFile(profilePath, 'utf8')
        return JSON.parse(content) as LocalProfile
    } catch {
        try {
            const content = await fs.readFile(getLegacyLocalProfilePath(dirname(profilePath)), 'utf8')
            return JSON.parse(content) as LocalProfile
        } catch {
            return null
        }
    }
}

function getLocalProfilePath(cwd: string): string {
    return join(cwd, localStateDirname, 'profile.json')
}

function getLegacyLocalProfilePath(cwd: string): string {
    return join(cwd, legacyLocalProfileFilename)
}

function isTheme(value: string): value is Theme {
    return value === 'dark' || value === 'light' || value === 'system'
}

function isApprovalMode(value: string): value is ApprovalMode {
    return value === 'read-only' || value === 'ask-before-write' || value === 'auto-approve'
}

function normalizeLocalProfile(profile: LocalProfile | null): LocalProfile | null {
    if (!profile) {
        return null
    }
    if (!isTheme(profile.theme) || !isApprovalMode(profile.approvalMode) || typeof profile.provider !== 'string') {
        return null
    }
    if (typeof profile.model !== 'string' || typeof profile.updatedAt !== 'string') {
        return null
    }
    return profile
}

function buildTaskCategory(prompt: string): string {
    const normalizedPrompt = prompt.trim().toLowerCase()
    if (normalizedPrompt.startsWith('patch ')) {
        return 'patch-review'
    }
    if (normalizedPrompt.startsWith('edit ')) {
        return 'edit-review'
    }
    if (normalizedPrompt.includes('<myhiss-write-file')) {
        return 'file-write'
    }
    if (
        /\b(refactor|format|cleanup|clean up|modernize|fix lint|type hint|typing|rewrite)\b/.test(normalizedPrompt) &&
        /\b(py|python|requirements\.txt|pyproject\.toml|setup\.py)\b/.test(normalizedPrompt)
    ) {
        return 'python-refactor'
    }
    if (/\b(read|analyze|analyse|explain|review|inspect|summarize)\b/.test(normalizedPrompt)) {
        return 'analysis'
    }
    if (/\b(venv|virtualenv|conda|pip|brew|requirements\.txt|pyproject\.toml|poetry)\b/.test(normalizedPrompt)) {
        return 'environment'
    }
    if (/\b(test|pytest|unit test|integration test|bug|failure|traceback|error)\b/.test(normalizedPrompt)) {
        return 'debugging'
    }
    return 'interactive'
}

function summarizeLineDiff(before: string, after: string): { additions: number; removals: number } {
    const beforeLines = splitDiffLines(before)
    const afterLines = splitDiffLines(after)
    const maxLength = Math.max(beforeLines.length, afterLines.length)
    let additions = 0
    let removals = 0
    for (let i = 0; i < maxLength; i += 1) {
        const previous = beforeLines[i]
        const next = afterLines[i]
        if (previous === next) {
            continue
        }
        if (typeof previous === 'string') {
            removals += 1
        }
        if (typeof next === 'string') {
            additions += 1
        }
    }
    return { additions, removals }
}

function splitDiffLines(content: string): string[] {
    const normalized = content.replaceAll('\r\n', '\n')
    if (normalized.length === 0) {
        return []
    }
    return normalized.endsWith('\n') ? normalized.slice(0, -1).split('\n') : normalized.split('\n')
}

function trimPreview(content: string, maxLines: number): string {
    return content
        .split('\n')
        .slice(0, maxLines)
        .join('\n')
}

function createWorkspaceSummary(entries: string[]): string {
    if (entries.length === 0) {
        return 'workspace appears empty at the top level'
    }
    return `top-level entries: ${entries.join(', ')}`
}

async function readWorkspaceSummary(rootDir: string): Promise<string> {
    try {
        const entries = await fs.readdir(rootDir, { withFileTypes: true })
        const summary = entries
            .filter((entry) => !entry.name.startsWith('.git'))
            .slice(0, 18)
            .map((entry) => `${entry.isDirectory() ? '[dir]' : '[file]'} ${entry.name}`)
        return createWorkspaceSummary(summary)
    } catch {
        return 'workspace summary unavailable'
    }
}

async function readReferencedFile(rootDir: string, prompt: string): Promise<ProviderReferencedFile | null> {
    const relativePath = extractFilePathFromText(prompt)
    if (!relativePath) {
        return null
    }
    const absolutePath = sanitizeAbsolutePath(rootDir, relativePath)
    if (!absolutePath) {
        return null
    }
    try {
        const content = await fs.readFile(absolutePath, 'utf8')
        const normalized = content.replaceAll('\r\n', '\n')
        const truncated = normalized.length > referencedFileCharacterLimit
        return {
            relativePath,
            content: truncated
                ? `${normalized.slice(0, referencedFileCharacterLimit).trimEnd()}\n... [truncated by Myhiss]\n`
                : normalized,
            truncated,
        }
    } catch {
        return null
    }
}

function printSessionHelp(): void {
    printState('ready')
    console.log('Session commands')
    console.log('/help   Show available session commands')
    console.log('/status Show current workspace, provider, approval mode, and draft state')
    console.log('/doctor Run the runtime doctor without leaving the session')
    console.log('/apply  Re-open review for the current pending draft')
    console.log('/retry  Retry the most recent prompt after a provider failure')
    console.log('/exit   Close the current session')
}

function printSessionStatus(options: {
    rootDir: string
    configurationSource: string
    startupProviderSource: string
    theme: Theme
    approvalMode: ApprovalMode
    provider: ProviderConfig
    providerSession: ResolvedProviderSession
    pendingDraft: FileCreationDraft | null
    recentDraft: FileCreationDraft | null
}): void {
    printState('ready')
    console.log('Session status')
    console.log(`Workspace: ${options.rootDir}`)
    console.log(`Configuration source: ${options.configurationSource}`)
    console.log(`Provider startup source: ${options.startupProviderSource}`)
    console.log(`Theme: ${options.theme}`)
    console.log(`Provider: ${options.provider.label}`)
    console.log(`Model: ${options.providerSession.model}`)
    console.log(`Base URL: ${options.providerSession.baseUrl ?? 'n/a'}`)
    console.log(`Approval mode: ${options.approvalMode}`)
    console.log(`Pending draft: ${options.pendingDraft?.relativePath ?? 'none'}`)
    console.log(`Recent draft: ${options.recentDraft?.relativePath ?? 'none'}`)
}

function buildTaskMetadata(prompt: string): LocalProfile['lastTask'] {
    const category = buildTaskCategory(prompt)
    const wordCount = prompt
        .trim()
        .split(/\s+/g)
        .filter((token) => token.length > 0).length
    return {
        category,
        wordCount,
        status: 'applied',
        updatedAt: new Date().toISOString(),
    }
}

async function saveTaskMetadata(profilePath: string, prompt: string): Promise<void> {
    const currentProfile = await readLocalProfile(profilePath)
    if (!currentProfile) {
        return
    }
    const nextProfile: LocalProfile = {
        ...currentProfile,
        updatedAt: new Date().toISOString(),
        lastTask: buildTaskMetadata(prompt),
    }
    await writeLocalProfile(profilePath, nextProfile)
}

type ParsedEditInstruction = {
    filePath: string
    findText: string
    replaceText: string
}

type ParsedPatchInstruction = {
    instructions: ParsedEditInstruction[]
}

type PromptPreviewOptions = {
    fullPreview: boolean
}

type FileEditProposal = {
    absolutePath: string
    before: string
    after: string
    matchLines: number[]
    replacementCount: number
    diff: {
        additions: number
        removals: number
    }
}

type FileCreationDraft = {
    relativePath: string
    absolutePath: string
    content: string
}

type WriteFileAction = {
    relativePath: string
    content: string
}

function parsePromptPreviewOptions(prompt: string): { cleanPrompt: string; options: PromptPreviewOptions } {
    const suffix = '--full-preview'
    const trimmed = prompt.trim()
    if (trimmed.endsWith(suffix)) {
        return {
            cleanPrompt: trimmed.slice(0, -suffix.length).trim(),
            options: { fullPreview: true },
        }
    }
    return {
        cleanPrompt: trimmed,
        options: { fullPreview: false },
    }
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function extractFilePathFromText(value: string): string | null {
    const patterns = [
        /`([./a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)`/g,
        /"([./a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)"/g,
        /'([./a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)'/g,
        /(^|[\s(])([./a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)(?=$|[\s),])/g,
    ]
    for (const pattern of patterns) {
        const matches = value.matchAll(pattern)
        for (const match of matches) {
            const candidate = (match[2] ?? match[1] ?? '').trim()
            if (!candidate || candidate.includes('://')) {
                continue
            }
            return candidate
        }
    }
    return null
}

function extractCodeHeaderPath(code: string): string | null {
    const firstLine = code.replaceAll('\r\n', '\n').split('\n')[0]?.trim() ?? ''
    const hashMatch = firstLine.match(/^#\s*([./a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)\s*$/)
    if (hashMatch?.[1]) {
        return hashMatch[1]
    }
    const slashMatch = firstLine.match(/^\/\/\s*([./a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)\s*$/)
    if (slashMatch?.[1]) {
        return slashMatch[1]
    }
    return null
}

function extractFirstCodeBlock(text: string): string | null {
    const match = text.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/)
    if (!match?.[1]) {
        return null
    }
    return match[1].trimEnd()
}

function normalizeDraftContent(code: string, relativePath: string): string {
    const normalized = code.replaceAll('\r\n', '\n')
    const lines = normalized.split('\n')
    const firstLine = lines[0]?.trim() ?? ''
    const baseName = relativePath.split('/').pop() ?? relativePath
    const escaped = escapeRegExp(baseName)
    const firstLineMatchesFileName =
        new RegExp(`^#\\s*${escaped}\\s*$`).test(firstLine) ||
        new RegExp(`^//\\s*${escaped}\\s*$`).test(firstLine)
    if (!firstLineMatchesFileName) {
        return normalized.trimEnd()
    }
    return lines.slice(1).join('\n').trim().trimEnd()
}

function extractWriteFileAction(reply: string): WriteFileAction | null {
    const match = reply.match(/<myhiss-write-file\s+path="([^"]+)"\s*>([\s\S]*?)<\/myhiss-write-file>/i)
    if (!match) {
        return null
    }
    const relativePath = match[1]?.trim() ?? ''
    const content = match[2]?.replaceAll('\r\n', '\n').trim() ?? ''
    if (!relativePath || !content) {
        return null
    }
    return {
        relativePath,
        content: content.endsWith('\n') ? content : `${content}\n`,
    }
}

function stripActionBlocks(reply: string): string {
    return reply.replace(/<myhiss-write-file\s+path="[^"]+"\s*>[\s\S]*?<\/myhiss-write-file>/gi, '').trim()
}

function buildDraftFromWriteFileAction(rootDir: string, action: WriteFileAction): FileCreationDraft | null {
    const absolutePath = sanitizeAbsolutePath(rootDir, action.relativePath)
    if (!absolutePath) {
        return null
    }
    return {
        relativePath: action.relativePath,
        absolutePath,
        content: action.content,
    }
}

function buildDraftFromAssistantReply(
    rootDir: string,
    assistantReply: string,
    draftReference: FileCreationDraft | null,
): FileCreationDraft | null {
    const writeFileAction = extractWriteFileAction(assistantReply)
    if (writeFileAction) {
        return buildDraftFromWriteFileAction(rootDir, writeFileAction)
    }
    const cleanedReply = stripActionBlocks(assistantReply)
    const extractedCode = extractFirstCodeBlock(cleanedReply)
    if (!extractedCode) {
        return null
    }
    const relativePath =
        extractCodeHeaderPath(extractedCode) ||
        extractFilePathFromText(cleanedReply) ||
        draftReference?.relativePath ||
        null
    if (!relativePath) {
        return null
    }
    const absolutePath = sanitizeAbsolutePath(rootDir, relativePath)
    if (!absolutePath) {
        return null
    }
    const normalizedContent = normalizeDraftContent(extractedCode, relativePath)
    if (normalizedContent.length === 0) {
        return null
    }
    return {
        relativePath,
        absolutePath,
        content: normalizedContent.endsWith('\n') ? normalizedContent : `${normalizedContent}\n`,
    }
}

async function ensureProviderSessionReady(
    rootDir: string,
    env: Record<string, string>,
    provider: (typeof providerConfigs)[number],
    initialSession: ResolvedProviderSession,
): Promise<{ providerSession: ResolvedProviderSession; credentialSource: CredentialStatusSource } | null> {
    let providerSession = initialSession
    let credentialSource: CredentialStatusSource = providerSession.credentialSource
    if (!provider.local && provider.apiKeyEnv && providerSession.validationError) {
        printState('needs-input')
        console.log(providerSession.validationError)
        const apiKey = await askSecret(`Enter API key for ${provider.label}: `)
        if (apiKey.length === 0) {
            printState('error')
            console.log(`Setup cancelled. ${provider.apiKeyEnv} remains unavailable for ${provider.label}.`)
            return null
        }
        await saveProviderCredential(rootDir, provider.id, apiKey)
        providerSession = await resolveProviderSession(
            {
                ...env,
                [provider.apiKeyEnv]: apiKey,
            },
            rootDir,
            provider,
        )
        credentialSource = 'prompt'
        if (providerSession.validationError) {
            printState('error')
            console.log(providerSession.validationError)
            return null
        }
    }
    return { providerSession, credentialSource }
}

async function runFileCreationReviewFlow(draft: FileCreationDraft, approvalMode: ApprovalMode): Promise<'applied' | 'rejected' | 'blocked'> {
    if (approvalMode === 'read-only') {
        printState('error')
        console.log('Read-only mode is active. No file was written.')
        return 'blocked'
    }

    let before = ''
    let exists = true
    try {
        before = await fs.readFile(draft.absolutePath, 'utf8')
    } catch {
        exists = false
    }
    const after = draft.content
    const diff = summarizeLineDiff(before, after)

    if (approvalMode === 'ask-before-write') {
        printState('reviewing')
        console.log('Review file creation')
        console.log(`Workspace: ${process.cwd()}`)
        console.log(`File: ${draft.absolutePath}`)
        console.log(`Operation: ${exists ? 'overwrite existing file' : 'create new file'}`)
        console.log(`Summary: +${diff.additions} -${diff.removals}`)
        console.log('')
        if (exists) {
            console.log('Current content (preview)')
            console.log(trimPreview(before, 24))
            console.log('')
        }
        console.log('New content (preview)')
        console.log(trimPreview(after, 40))
        console.log('')
        const decision = await askChoiceWithArrows('Confirm file write?', ['Yes', 'No'], 0)
        if (decision === 1) {
            printState('success')
            console.log('File write rejected.')
            return 'rejected'
        }
    }

    printState('applying')
    await fs.mkdir(dirname(draft.absolutePath), { recursive: true })
    await fs.writeFile(draft.absolutePath, after, 'utf8')
    printState('success')
    console.log(`File saved: ${draft.absolutePath}`)
    return 'applied'
}

function parseSingleEditPayload(payload: string): ParsedEditInstruction | null {
    const separatorIndex = payload.indexOf('::')
    if (separatorIndex === -1) {
        return null
    }
    const rawPath = payload.slice(0, separatorIndex).trim()
    const operation = payload.slice(separatorIndex + 2).trim()
    const arrowIndex = operation.indexOf('=>')
    if (!rawPath || arrowIndex === -1) {
        return null
    }
    const findText = operation.slice(0, arrowIndex).trim()
    const replaceText = operation.slice(arrowIndex + 2).trim()
    if (!findText) {
        return null
    }
    return {
        filePath: rawPath,
        findText,
        replaceText,
    }
}

function parseEditInstruction(prompt: string): ParsedEditInstruction | null {
    const trimmed = prompt.trim()
    if (!trimmed.startsWith('edit ')) {
        return null
    }
    return parseSingleEditPayload(trimmed.slice(5))
}

function parsePatchInstruction(prompt: string): ParsedPatchInstruction | null {
    const trimmed = prompt.trim()
    if (!trimmed.startsWith('patch ')) {
        return null
    }
    const rawBatch = trimmed.slice(6).trim()
    if (!rawBatch) {
        return null
    }
    const parts = rawBatch
        .split(';;')
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
    if (parts.length === 0) {
        return null
    }
    const instructions: ParsedEditInstruction[] = []
    for (const part of parts) {
        const parsed = parseSingleEditPayload(part)
        if (!parsed) {
            return null
        }
        instructions.push(parsed)
    }
    return { instructions }
}

function sanitizeAbsolutePath(rootDir: string, rawPath: string): string | null {
    const candidatePath = resolve(rootDir, rawPath)
    const normalizedRoot = resolve(rootDir)
    if (candidatePath === normalizedRoot || candidatePath.startsWith(`${normalizedRoot}/`)) {
        return candidatePath
    }
    return null
}

function findAllLineNumbers(content: string, snippet: string): number[] {
    const results: number[] = []
    let searchIndex = 0
    while (searchIndex < content.length) {
        const matchIndex = content.indexOf(snippet, searchIndex)
        if (matchIndex === -1) {
            break
        }
        const contentUntilMatch = content.slice(0, matchIndex)
        results.push(contentUntilMatch.split('\n').length)
        searchIndex = matchIndex + snippet.length
    }
    return results
}

function createMergedContextPreview(content: string, focusLines: number[], radius: number, maxBlocks: number): string {
    const lines = content.split('\n')
    const uniqueSortedLines = [...new Set(focusLines)].sort((left, right) => left - right)
    const limitedLines = maxBlocks > 0 ? uniqueSortedLines.slice(0, maxBlocks) : uniqueSortedLines
    if (limitedLines.length === 0) {
        return ''
    }

    const ranges = limitedLines.map((line) => ({
        start: Math.max(1, line - radius),
        end: Math.min(lines.length, line + radius),
    }))
    const mergedRanges: Array<{ start: number; end: number }> = []
    for (const range of ranges) {
        const current = mergedRanges[mergedRanges.length - 1]
        if (!current || range.start > current.end + 1) {
            mergedRanges.push({ ...range })
            continue
        }
        current.end = Math.max(current.end, range.end)
    }

    const preview: string[] = []
    for (let index = 0; index < mergedRanges.length; index += 1) {
        const range = mergedRanges[index]
        preview.push(`Block ${index + 1} (${range.start}-${range.end})`)
        for (let line = range.start; line <= range.end; line += 1) {
            const marker = limitedLines.includes(line) ? '>' : ' '
            preview.push(`${marker}${line.toString().padStart(4, ' ')} | ${lines[line - 1] ?? ''}`)
        }
        if (index + 1 < mergedRanges.length) {
            preview.push('...')
        }
    }
    const omittedCount = uniqueSortedLines.length - limitedLines.length
    if (omittedCount > 0) {
        preview.push(`... omitted ${omittedCount} match block(s). Use --full-preview to show all.`)
    }
    return preview.join('\n')
}

async function buildFileEditProposal(rootDir: string, instruction: ParsedEditInstruction): Promise<FileEditProposal | null> {
    const absolutePath = sanitizeAbsolutePath(rootDir, instruction.filePath)
    if (!absolutePath) {
        printState('error')
        console.log(`Edit rejected: target file must stay inside current workspace (${instruction.filePath}).`)
        return null
    }

    let before = ''
    try {
        before = await fs.readFile(absolutePath, 'utf8')
    } catch {
        printState('error')
        console.log(`Edit rejected: target file was not found (${absolutePath}).`)
        return null
    }

    const matchLines = findAllLineNumbers(before, instruction.findText)
    if (matchLines.length === 0) {
        printState('error')
        console.log(`Edit rejected: find segment was not found (${absolutePath}).`)
        return null
    }
    const replacementCount = matchLines.length

    const after = before.replaceAll(instruction.findText, instruction.replaceText)
    if (after === before) {
        printState('error')
        console.log(`Edit rejected: replacement produced no changes (${absolutePath}).`)
        return null
    }
    const diff = summarizeLineDiff(before, after)
    return {
        absolutePath,
        before,
        after,
        matchLines,
        replacementCount,
        diff,
    }
}

async function runMetadataReviewFlow(profilePath: string, prompt: string): Promise<void> {
    const previousProfile = await readLocalProfile(profilePath)
    if (!previousProfile) {
        printState('error')
        console.log('Unable to open local profile for review flow.')
        return
    }

    const category = buildTaskCategory(prompt)
    const wordCount = prompt
        .trim()
        .split(/\s+/g)
        .filter((token) => token.length > 0).length

    const proposal: LocalProfile = {
        ...previousProfile,
        updatedAt: new Date().toISOString(),
        lastTask: {
            category,
            wordCount,
            status: 'planned',
            updatedAt: new Date().toISOString(),
        },
    }

    const before = JSON.stringify(previousProfile, null, 2)
    const after = JSON.stringify(proposal, null, 2)
    const diff = summarizeLineDiff(before, after)

    printState('reviewing')
    console.log('Review changes')
    console.log(`File: ${profilePath}`)
    console.log(`Summary: +${diff.additions} -${diff.removals}`)
    console.log('')
    console.log('Before')
    console.log(trimPreview(before, 20))
    console.log('')
    console.log('After')
    console.log(trimPreview(after, 24))
    console.log('')

    const reviewOptions = ['Apply', 'Reject', 'Revise']
    const reviewChoice = await askChoice('Choose review action:', reviewOptions, 0)

    if (reviewChoice === 1) {
        const rejectedProfile: LocalProfile = {
            ...previousProfile,
            updatedAt: new Date().toISOString(),
            lastTask: {
                category,
                wordCount,
                status: 'rejected',
                updatedAt: new Date().toISOString(),
            },
        }
        printState('applying')
        await writeLocalProfile(profilePath, rejectedProfile)
        printState('success')
        console.log('Change rejected. No proposed update applied.')
        return
    }

    if (reviewChoice === 2) {
        printState('needs-input')
        const revisedPrompt = await askInput('Revised prompt > ')
        const revisedCategory = buildTaskCategory(revisedPrompt)
        const revisedWordCount = revisedPrompt
            .trim()
            .split(/\s+/g)
            .filter((token) => token.length > 0).length
        const revisedProfile: LocalProfile = {
            ...previousProfile,
            updatedAt: new Date().toISOString(),
            lastTask: {
                category: revisedCategory,
                wordCount: revisedWordCount,
                status: 'revised',
                updatedAt: new Date().toISOString(),
            },
        }
        printState('applying')
        await writeLocalProfile(profilePath, revisedProfile)
        printState('success')
        console.log('Revised task metadata applied.')
        return
    }

    const appliedProfile: LocalProfile = {
        ...proposal,
        lastTask: {
            category,
            wordCount,
            status: 'applied',
            updatedAt: new Date().toISOString(),
        },
    }
    printState('applying')
    await writeLocalProfile(profilePath, appliedProfile)
    printState('success')
    console.log('Proposed update applied.')
}

async function runFileEditReviewFlow(rootDir: string, prompt: string, approvalMode: ApprovalMode): Promise<boolean> {
    const parsedPrompt = parsePromptPreviewOptions(prompt)
    const parsed = parseEditInstruction(parsedPrompt.cleanPrompt)
    if (!parsed) {
        return false
    }
    if (approvalMode === 'read-only') {
        printState('error')
        console.log('Read-only mode is active. File edits are disabled.')
        return true
    }

    const proposal = await buildFileEditProposal(rootDir, parsed)
    if (!proposal) {
        return true
    }
    printState('reviewing')
    console.log('Review file edit')
    console.log(`File: ${proposal.absolutePath}`)
    console.log(`Summary: +${proposal.diff.additions} -${proposal.diff.removals}`)
    console.log(`Matches: ${proposal.replacementCount}`)
    console.log(`Match lines: ${proposal.matchLines.join(', ')}`)
    console.log(`Preview mode: ${parsedPrompt.options.fullPreview ? 'full' : 'compact'}`)
    console.log('')
    console.log('Before (context)')
    console.log(
        createMergedContextPreview(
            proposal.before,
            proposal.matchLines,
            3,
            parsedPrompt.options.fullPreview ? 0 : 5,
        ),
    )
    console.log('')
    console.log('After (context)')
    console.log(
        createMergedContextPreview(
            proposal.after,
            proposal.matchLines,
            3,
            parsedPrompt.options.fullPreview ? 0 : 5,
        ),
    )
    console.log('')

    const reviewOptions = ['Apply', 'Reject', 'Revise']
    const reviewChoice = await askChoice('Choose review action:', reviewOptions, 0)
    if (reviewChoice === 1) {
        printState('success')
        console.log('File edit rejected.')
        return true
    }

    if (reviewChoice === 2) {
        printState('needs-input')
        const revisedPrompt = await askInput('Revised edit command > ')
        const handled = await runFileEditReviewFlow(rootDir, revisedPrompt, approvalMode)
        if (!handled) {
            printState('error')
            console.log('Revised command is invalid. Expected format: edit <path> :: <find> => <replace> [--full-preview]')
        }
        return true
    }

    printState('applying')
    await fs.writeFile(proposal.absolutePath, proposal.after, 'utf8')
    printState('success')
    console.log(`File updated: ${proposal.absolutePath}`)
    return true
}

async function runPatchReviewFlow(rootDir: string, prompt: string, approvalMode: ApprovalMode): Promise<boolean> {
    const parsedPrompt = parsePromptPreviewOptions(prompt)
    const parsed = parsePatchInstruction(parsedPrompt.cleanPrompt)
    if (!parsed) {
        return false
    }
    if (approvalMode === 'read-only') {
        printState('error')
        console.log('Read-only mode is active. Patch edits are disabled.')
        return true
    }

    const proposals: FileEditProposal[] = []
    for (const instruction of parsed.instructions) {
        const proposal = await buildFileEditProposal(rootDir, instruction)
        if (!proposal) {
            return true
        }
        proposals.push(proposal)
    }

    printState('reviewing')
    console.log('Review patch batch')
    console.log(`Files: ${proposals.length}`)
    console.log(`Preview mode: ${parsedPrompt.options.fullPreview ? 'full' : 'compact'}`)
    for (const proposal of proposals) {
        console.log('')
        console.log(`File: ${proposal.absolutePath}`)
        console.log(`Summary: +${proposal.diff.additions} -${proposal.diff.removals}`)
        console.log(`Matches: ${proposal.replacementCount} (${proposal.matchLines.join(', ')})`)
        console.log('Before (context)')
        console.log(
            createMergedContextPreview(
                proposal.before,
                proposal.matchLines,
                2,
                parsedPrompt.options.fullPreview ? 0 : 4,
            ),
        )
        console.log('After (context)')
        console.log(
            createMergedContextPreview(
                proposal.after,
                proposal.matchLines,
                2,
                parsedPrompt.options.fullPreview ? 0 : 4,
            ),
        )
    }
    console.log('')

    const reviewOptions = ['Apply', 'Reject', 'Revise']
    const reviewChoice = await askChoice('Choose patch action:', reviewOptions, 0)
    if (reviewChoice === 1) {
        printState('success')
        console.log('Patch rejected.')
        return true
    }

    if (reviewChoice === 2) {
        printState('needs-input')
        const revisedPatch = await askInput('Revised patch command > ')
        const handled = await runPatchReviewFlow(rootDir, revisedPatch, approvalMode)
        if (!handled) {
            printState('error')
            console.log(
                'Revised patch is invalid. Expected format: patch <path> :: <find> => <replace> ;; <path> :: <find> => <replace> [--full-preview]',
            )
        }
        return true
    }

    printState('applying')
    const appliedPaths: string[] = []
    try {
        for (const proposal of proposals) {
            await fs.writeFile(proposal.absolutePath, proposal.after, 'utf8')
            appliedPaths.push(proposal.absolutePath)
        }
    } catch {
        for (const appliedPath of appliedPaths) {
            const original = proposals.find((proposal) => proposal.absolutePath === appliedPath)
            if (!original) {
                continue
            }
            await fs.writeFile(appliedPath, original.before, 'utf8')
        }
        printState('error')
        console.log('Patch failed during apply. Previous file states were restored.')
        return true
    }
    printState('success')
    console.log(`Patch applied for ${proposals.length} file(s).`)
    return true
}

async function runTaskReviewFlow(rootDir: string, prompt: string, approvalMode: ApprovalMode): Promise<boolean> {
    const handledAsPatch = await runPatchReviewFlow(rootDir, prompt, approvalMode)
    if (handledAsPatch) {
        return true
    }
    const handledAsFileEdit = await runFileEditReviewFlow(rootDir, prompt, approvalMode)
    if (handledAsFileEdit) {
        return true
    }
    return false
}

async function runInteractiveFlow(rootDir: string): Promise<void> {
    const env = await loadProjectEnv(rootDir)
    const startupProviderResolution = await buildStartupProviderEnv(env.mergedEnv, rootDir)
    printState('boot')
    printWelcome()

    const trustOptions = ['Trust and continue', 'Exit setup']
    const trustChoice = await askChoice('Trust current workspace?', trustOptions, 0)
    if (trustChoice === 1) {
        printState('completed')
        console.log('Setup cancelled.')
        return
    }

    const savedProfilePath = getLocalProfilePath(rootDir)
    const savedProfile = normalizeLocalProfile(await readLocalProfile(savedProfilePath))
    const savedProvider = savedProfile ? getProviderById(savedProfile.provider) : null

    let theme: Theme
    let approvalMode: ApprovalMode
    let provider: (typeof providerConfigs)[number]
    let providerSession: ResolvedProviderSession
    let credentialSource: CredentialStatusSource
    let configurationSource = 'new workspace setup'
    let activeStartupProviderSource = startupProviderResolution.source

    if (savedProfile && savedProvider) {
        printState('onboarding')
        const resumeOptions = ['Use saved profile', 'Run setup again', 'Exit']
        const resumeChoice = await askChoice('Saved workspace profile found. Continue with existing setup?', resumeOptions, 0)
        if (resumeChoice === 2) {
            printState('completed')
            console.log('Setup cancelled.')
            return
        }
        if (resumeChoice === 0) {
            theme = savedProfile.theme
            approvalMode = savedProfile.approvalMode
            provider = savedProvider
            const providerEnv = buildProviderSelectionEnv(env.mergedEnv, startupProviderResolution, provider)
            const readySession = await ensureProviderSessionReady(
                rootDir,
                providerEnv,
                provider,
                await resolveProviderSession(providerEnv, rootDir, provider),
            )
            if (!readySession) {
                return
            }
            providerSession = readySession.providerSession
            credentialSource = readySession.credentialSource
            configurationSource = 'saved workspace profile'
        } else {
            printState('onboarding')
            const themeOptions: Theme[] = ['dark', 'light', 'system']
            const themeChoice = await askChoice('Choose your theme:', themeOptions, 0)
            theme = themeOptions[themeChoice]

            const providerOptions = providerConfigs.map((providerOption) =>
                providerOption.local ? `${providerOption.label} (local)` : providerOption.label,
            )
            const defaultProviderId = getConfiguredDefaultProviderId(startupProviderResolution.env)
            const defaultProviderValidationError = getDefaultProviderValidationError(startupProviderResolution.env)
            if (defaultProviderValidationError) {
                printState('error')
                console.log(defaultProviderValidationError)
            }
            const providerDefaultIndex = Math.max(
                0,
                providerConfigs.findIndex((providerOption) => providerOption.id === defaultProviderId),
            )
            const providerChoice = await askChoice('Choose your provider:', providerOptions, providerDefaultIndex)
            provider = providerConfigs[providerChoice]
            const providerEnv = buildProviderSelectionEnv(env.mergedEnv, startupProviderResolution, provider)
            const readySession = await ensureProviderSessionReady(
                rootDir,
                providerEnv,
                provider,
                await resolveProviderSession(providerEnv, rootDir, provider),
            )
            if (!readySession) {
                return
            }
            providerSession = readySession.providerSession
            credentialSource = readySession.credentialSource

            const approvalOptions: ApprovalMode[] = ['ask-before-write', 'read-only', 'auto-approve']
            const approvalChoice = await askChoice('Choose approval mode:', approvalOptions, 0)
            approvalMode = approvalOptions[approvalChoice]
        }
    } else {
        printState('onboarding')
        const themeOptions: Theme[] = ['dark', 'light', 'system']
        const themeChoice = await askChoice('Choose your theme:', themeOptions, 0)
        theme = themeOptions[themeChoice]

        const providerOptions = providerConfigs.map((providerOption) =>
            providerOption.local ? `${providerOption.label} (local)` : providerOption.label,
        )
        const defaultProviderId = getConfiguredDefaultProviderId(startupProviderResolution.env)
        const defaultProviderValidationError = getDefaultProviderValidationError(startupProviderResolution.env)
        if (defaultProviderValidationError) {
            printState('error')
            console.log(defaultProviderValidationError)
        }
        const providerDefaultIndex = Math.max(
            0,
            providerConfigs.findIndex((providerOption) => providerOption.id === defaultProviderId),
        )
        const providerChoice = await askChoice('Choose your provider:', providerOptions, providerDefaultIndex)
        provider = providerConfigs[providerChoice]
        const providerEnv = buildProviderSelectionEnv(env.mergedEnv, startupProviderResolution, provider)
        const readySession = await ensureProviderSessionReady(
            rootDir,
            providerEnv,
            provider,
            await resolveProviderSession(providerEnv, rootDir, provider),
        )
        if (!readySession) {
            return
        }
        providerSession = readySession.providerSession
        credentialSource = readySession.credentialSource

        const approvalOptions: ApprovalMode[] = ['ask-before-write', 'read-only', 'auto-approve']
        const approvalChoice = await askChoice('Choose approval mode:', approvalOptions, 0)
        approvalMode = approvalOptions[approvalChoice]
    }

    const profile: LocalProfile = {
        theme,
        provider: provider.id,
        model: providerSession.model,
        approvalMode,
        updatedAt: new Date().toISOString(),
    }

    const profilePath = await saveLocalProfile(rootDir, profile)
    const providerProfilePath = await saveProviderProfile(rootDir, provider.id, providerSession.model)
    printState('ready')
    console.log('')
    console.log(`Configuration source: ${configurationSource}`)
    console.log(`Provider startup source: ${activeStartupProviderSource}`)
    console.log(`Theme selected: ${theme}`)
    console.log(`Provider selected: ${provider.label}`)
    console.log(`Model selected: ${providerSession.model}`)
    console.log(`Base URL: ${providerSession.baseUrl ?? 'n/a'}`)
    console.log(`Approval mode: ${approvalMode}`)
    if (!provider.local) {
        const credentialStatus =
            credentialSource === 'env'
                ? 'loaded from environment'
                : credentialSource === 'local'
                    ? 'loaded from local credential store'
                    : credentialSource === 'prompt'
                        ? 'captured in this session and saved locally'
                        : 'missing'
        console.log(`Credential status: ${credentialStatus}`)
        console.log(`Credential store: ${getCredentialStorePath(rootDir)}`)
    }
    console.log(`Workspace profile saved: ${profilePath}`)
    console.log(`Provider profile saved: ${providerProfilePath}`)
    console.log('')

    let pendingDraft: FileCreationDraft | null = null
    let recentDraft: FileCreationDraft | null = null
    let lastPrompt: string | null = null
    let queuedPrompt: string | null = null
    while (true) {
        printState('needs-input')
        let prompt: string = queuedPrompt ?? ''
        queuedPrompt = null
        if (!prompt) {
            prompt = await askInput('Prompt > ')
        }
        if (prompt.trim() === '/exit') {
            printState('completed')
            return
        }
        if (prompt.trim() === '/help') {
            printSessionHelp()
            continue
        }
        if (prompt.trim() === '/status') {
            printSessionStatus({
                rootDir,
                configurationSource,
                startupProviderSource: activeStartupProviderSource,
                theme,
                approvalMode,
                provider,
                providerSession,
                pendingDraft,
                recentDraft,
            })
            continue
        }
        if (prompt.trim() === '/doctor') {
            await runDoctor(rootDir, {})
            continue
        }
        if (prompt.trim() === '/apply') {
            if (!pendingDraft) {
                printState('success')
                console.log('No pending draft is available for review.')
                continue
            }
            const writeResult = await runFileCreationReviewFlow(pendingDraft, approvalMode)
            recentDraft = pendingDraft
            if (writeResult === 'applied') {
                pendingDraft = null
            }
            continue
        }
        if (prompt.trim() === '/retry') {
            if (!lastPrompt) {
                printState('success')
                console.log('No previous prompt is available to retry.')
                continue
            }
            printState('planning')
            console.log(`Retrying previous prompt: ${lastPrompt}`)
            queuedPrompt = lastPrompt
            continue
        }
        if (prompt.trim().length === 0) {
            continue
        }
        lastPrompt = prompt
        console.log('')
        printState('planning')
        console.log(`Workspace: ${rootDir}`)
        console.log(`Request received: ${prompt}`)
        if (pendingDraft) {
            console.log(`Pending draft: ${pendingDraft.relativePath}`)
        } else if (recentDraft) {
            console.log(`Recent draft context: ${recentDraft.relativePath}`)
        }
        const handledAsMutationFlow = await runTaskReviewFlow(rootDir, prompt, approvalMode)
        if (handledAsMutationFlow) {
            await saveTaskMetadata(profilePath, prompt)
            continue
        }
        try {
            const currentEnv = await loadProjectEnv(rootDir)
            const currentStartupProviderResolution = await buildStartupProviderEnv(currentEnv.mergedEnv, rootDir)
            activeStartupProviderSource = currentStartupProviderResolution.source
            const providerEnv = buildProviderSelectionEnv(currentEnv.mergedEnv, currentStartupProviderResolution, provider)
            const readySession = await ensureProviderSessionReady(
                rootDir,
                providerEnv,
                provider,
                await resolveProviderSession(providerEnv, rootDir, provider),
            )
            if (!readySession) {
                continue
            }
            providerSession = readySession.providerSession
            credentialSource = readySession.credentialSource
            const workspaceSummary = await readWorkspaceSummary(rootDir)
            const referencedFile = await readReferencedFile(rootDir, prompt)
            const assistantReply = await generateAssistantResponse(providerSession, prompt, {
                workspacePath: rootDir,
                approvalMode,
                workspaceSummary,
                pendingDraft,
                recentDraft,
                referencedFile,
            })
            const visibleReply = stripActionBlocks(assistantReply)
            printState('success')
            console.log('')
            console.log(`Myhiss > ${visibleReply.length > 0 ? visibleReply : 'Action prepared.'}`)
            const draftFromReply = buildDraftFromAssistantReply(rootDir, assistantReply, pendingDraft ?? recentDraft)
            if (draftFromReply) {
                pendingDraft = draftFromReply
                recentDraft = draftFromReply
                const writeResult = await runFileCreationReviewFlow(draftFromReply, approvalMode)
                if (writeResult === 'applied') {
                    pendingDraft = null
                } else {
                    console.log('Draft pending. Ask Myhiss to apply it again when you are ready.')
                }
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            printState('error')
            console.log(`Failed to query ${provider.label}: ${message}`)
        }
        await saveTaskMetadata(profilePath, prompt)
    }
}

async function buildDoctorReport(rootDir: string): Promise<DoctorReport> {
    const env = await loadProjectEnv(rootDir)
    const startupProviderResolution = await buildStartupProviderEnv(env.mergedEnv, rootDir)
    const credentialStore = await readCredentialStore(rootDir)
    const defaultProvider = getConfiguredDefaultProviderId(startupProviderResolution.env)
    const availableProviders = providerConfigs.map((provider) => provider.id)
    const providerStatuses = await Promise.all(
        providerConfigs.map(async (provider) => {
            const providerEnv = buildProviderSelectionEnv(env.mergedEnv, startupProviderResolution, provider)
            const session = await resolveProviderSession(providerEnv, rootDir, provider)
            return {
                id: provider.id,
                label: provider.label,
                local: provider.local,
                model: session.model,
                baseUrl: session.baseUrl,
                credentialSource: session.credentialSource,
                ready: session.validationError === null,
                validationError: session.validationError,
            } satisfies DoctorProviderStatus
        }),
    )
    const missingApiKeyProviders = providerStatuses
        .filter((status) => !status.local && status.credentialSource === 'none')
        .map((status) => status.id)
    const startupProviderStatus = providerStatuses.find((status) => status.id === defaultProvider)
    const profilePath = getLocalProfilePath(rootDir)
    const providerProfilePath = getProviderProfilePath(rootDir)
    const credentialStorePath = getCredentialStorePath(rootDir)
    let profileExists = false
    let providerProfileExists = false
    let credentialStoreExists = false
    try {
        await fs.access(profilePath)
        profileExists = true
    } catch {
        profileExists = false
    }
    try {
        await fs.access(providerProfilePath)
        providerProfileExists = true
    } catch {
        providerProfileExists = false
    }
    try {
        await fs.access(credentialStorePath)
        credentialStoreExists = true
    } catch {
        credentialStoreExists = false
    }

    return {
        ok:
            getDefaultProviderValidationError(startupProviderResolution.env) === null &&
            Boolean(startupProviderStatus?.ready),
        nodeVersion: process.version,
        cwd: rootDir,
        rootDir,
        profilePath,
        profileExists,
        providerProfilePath,
        providerProfileExists,
        credentialStorePath,
        credentialStoreExists,
        credentialedProviders: Object.keys(credentialStore.providers),
        defaultProvider,
        startupProviderSource: startupProviderResolution.source,
        availableProviders,
        defaultProviderValidationError: getDefaultProviderValidationError(startupProviderResolution.env),
        missingApiKeyProviders,
        providerStatuses,
    }
}

async function runDoctor(rootDir: string, options: { json?: boolean; out?: string }): Promise<void> {
    const report = await buildDoctorReport(rootDir)
    const json = JSON.stringify(report, null, 2)

    if (options.out) {
        const outputPath = resolve(process.cwd(), options.out)
        await fs.mkdir(resolve(outputPath, '..'), { recursive: true })
        await fs.writeFile(outputPath, `${json}\n`, 'utf8')
    }

    if (options.json) {
        console.log(json)
        return
    }

    console.log('Myhiss Runtime Doctor')
    console.log(`ok: ${report.ok}`)
    console.log(`node: ${report.nodeVersion}`)
    console.log(`cwd: ${report.cwd}`)
    console.log(`root: ${report.rootDir}`)
    console.log(`profile: ${report.profileExists ? 'found' : 'not found'} (${report.profilePath})`)
    console.log(`provider profile: ${report.providerProfileExists ? 'found' : 'not found'} (${report.providerProfilePath})`)
    console.log(`credential store: ${report.credentialStoreExists ? 'found' : 'not found'} (${report.credentialStorePath})`)
    console.log(`credentialed providers: ${report.credentialedProviders.length > 0 ? report.credentialedProviders.join(', ') : 'none'}`)
    console.log(`default provider: ${report.defaultProvider}`)
    console.log(`startup provider source: ${report.startupProviderSource}`)
    console.log(`providers: ${report.availableProviders.join(', ')}`)
    if (report.defaultProviderValidationError) {
        console.log(`default provider error: ${report.defaultProviderValidationError}`)
    }
    if (report.missingApiKeyProviders.length > 0) {
        console.log(`missing api keys: ${report.missingApiKeyProviders.join(', ')}`)
    } else {
        console.log('missing api keys: none')
    }
    for (const providerStatus of report.providerStatuses) {
        const readiness = providerStatus.ready ? 'ready' : 'blocked'
        const source =
            providerStatus.credentialSource === 'none'
                ? 'none'
                : providerStatus.credentialSource
        const suffix = providerStatus.validationError ? ` — ${providerStatus.validationError}` : ''
        console.log(
            `provider ${providerStatus.id}: ${readiness} | model=${providerStatus.model} | baseUrl=${providerStatus.baseUrl ?? 'n/a'} | credential=${source}${suffix}`,
        )
    }
}

function createCliProgram(rootDir: string, version: string): Command {
    const program = new Command()
        .name('myhiss')
        .description('Myhiss terminal assistant for Python-focused engineering workflows')
        .version(version)

    program
        .command('doctor')
        .description('Check runtime readiness and environment configuration')
        .option('--json', 'Print doctor report as JSON')
        .option('--out <path>', 'Write doctor report to a file path')
        .action(async (options: { json?: boolean; out?: string }) => {
            await runDoctor(rootDir, options)
        })

    program.action(async () => {
        await runInteractiveFlow(rootDir)
    })

    return program
}

type CliRunOptions = {
    workspaceDir?: string
    packageRootDir?: string
}

export async function runCli(argv: string[] = process.argv, options: CliRunOptions = {}): Promise<void> {
    const workspaceDir = options.workspaceDir ?? getRootDir()
    const packageRootDir = options.packageRootDir ?? workspaceDir
    const version = await getPackageVersion(packageRootDir)
    const program = createCliProgram(workspaceDir, version)
    await program.parseAsync(argv)
}

function isDirectExecution(): boolean {
    const invokedPath = process.argv[1]
    if (!invokedPath) {
        return false
    }
    return import.meta.url === pathToFileURL(resolve(invokedPath)).href
}

if (isDirectExecution()) {
    const workspaceDir = getRootDir()
    runCli(process.argv, { workspaceDir, packageRootDir: workspaceDir }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`myhiss failed: ${message}`)
        process.exit(1)
    })
}
