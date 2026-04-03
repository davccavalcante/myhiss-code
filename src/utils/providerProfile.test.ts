import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

async function loadProviderRuntime(): Promise<typeof import('../services/providerRuntime.js')> {
    const moduleUrl = new URL('../services/providerRuntime.ts', import.meta.url).href
    return Function(`return import(${JSON.stringify(moduleUrl)})`)() as Promise<typeof import('../services/providerRuntime.js')>
}

test('local profile save function writes the workspace profile inside .myhiss', () => {
    const cliSource = readFileSync(join(process.cwd(), 'src/cli.ts'), 'utf8')

    assert.ok(cliSource.includes('function saveLocalProfile'))
    assert.ok(cliSource.includes("return join(cwd, localStateDirname, 'profile.json')"))
    assert.ok(cliSource.includes('await fs.chmod(profilePath, 0o600)'))
})

test('local profile type contains core onboarding fields', () => {
    const cliSource = readFileSync(join(process.cwd(), 'src/cli.ts'), 'utf8')

    assert.ok(cliSource.includes('type LocalProfile = {'))
    assert.ok(cliSource.includes('theme: Theme'))
    assert.ok(cliSource.includes('provider: string'))
    assert.ok(cliSource.includes('approvalMode: ApprovalMode'))
})

test('startup provider env loads the saved provider profile when no explicit process override exists', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'myhiss-provider-profile-'))

    try {
        const { buildStartupProviderEnv, saveProviderProfile } = await loadProviderRuntime()
        await saveProviderProfile(cwd, 'gemini', 'gemini-2.5-pro')
        const resolution = await buildStartupProviderEnv({}, cwd, {})

        assert.equal(resolution.source, 'provider-profile')
        assert.equal(resolution.profile?.provider, 'gemini')
        assert.equal(resolution.profile?.model, 'gemini-2.5-pro')
        assert.equal(resolution.env.MYHISS_DEFAULT_PROVIDER, 'gemini')
        assert.equal(resolution.env.GEMINI_MODEL, 'gemini-2.5-pro')
        assert.equal(resolution.env.MYHISS_MODEL_OVERRIDE, 'gemini-2.5-pro')
    } finally {
        await rm(cwd, { recursive: true, force: true })
    }
})

test('startup provider env reports explicit process env precedence', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'myhiss-provider-profile-'))

    try {
        const { buildStartupProviderEnv, saveProviderProfile } = await loadProviderRuntime()
        await saveProviderProfile(cwd, 'gemini', 'gemini-2.5-pro')
        const resolution = await buildStartupProviderEnv(
            {
                MYHISS_DEFAULT_PROVIDER: 'openai',
                OPENAI_MODEL: 'gpt-4o-mini',
            },
            cwd,
            { MYHISS_DEFAULT_PROVIDER: 'openai' },
        )

        assert.equal(resolution.source, 'explicit-process-env')
        assert.equal(resolution.profile, null)
        assert.equal(resolution.env.MYHISS_DEFAULT_PROVIDER, 'openai')
        assert.equal(resolution.env.OPENAI_MODEL, 'gpt-4o-mini')
    } finally {
        await rm(cwd, { recursive: true, force: true })
    }
})
