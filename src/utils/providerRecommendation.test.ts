import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

async function loadProviderRuntime(): Promise<typeof import('../services/providerRuntime.js')> {
    const moduleUrl = new URL('../services/providerRuntime.ts', import.meta.url).href
    return Function(`return import(${JSON.stringify(moduleUrl)})`)() as Promise<typeof import('../services/providerRuntime.js')>
}

function runTsxScript(scriptRelativePath: string, args: string[], env: Record<string, string>) {
    const sanitizedEnv = { ...process.env }
    for (const key of [
        'ANTHROPIC_API_KEY',
        'XAI_API_KEY',
        'GOOGLE_API_KEY',
        'OPENAI_API_KEY',
        'DEEPSEEK_API_KEY',
        'GROQ_API_KEY',
        'MISTRAL_API_KEY',
        'OPENROUTER_API_KEY',
    ]) {
        delete sanitizedEnv[key]
    }
    return spawnSync(
        process.execPath,
        [join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), join(process.cwd(), scriptRelativePath), ...args],
        {
            cwd: process.cwd(),
            env: {
                ...sanitizedEnv,
                ...env,
            },
            encoding: 'utf8',
        },
    )
}

test('provider runtime exposes all supported providers', async () => {
    const { providerConfigs } = await loadProviderRuntime()
    const providerIds = providerConfigs.map((provider) => provider.id)

    assert.deepEqual(providerIds, [
        'claude',
        'grok',
        'gemini',
        'openai',
        'deepseek',
        'groq',
        'mistral',
        'openrouter',
        'ollama',
    ])
})

test('provider recommendation respects the configured default provider when it is usable', () => {
    const result = runTsxScript('scripts/provider-recommend.ts', [], {
        MYHISS_DEFAULT_PROVIDER: 'groq',
        GROQ_API_KEY: 'groq-live-key',
        GROQ_MODEL: 'llama-3.3-70b-versatile',
    })
    const recommendation = JSON.parse(result.stdout) as {
        provider: string
        model: string
    }

    assert.equal(result.status, 0)
    assert.equal(recommendation.provider, 'groq')
    assert.equal(recommendation.model, 'llama-3.3-70b-versatile')
})

test('provider recommendation falls back to another configured cloud provider when the default is not usable', () => {
    const result = runTsxScript('scripts/provider-recommend.ts', [], {
        MYHISS_DEFAULT_PROVIDER: 'openai',
        OPENAI_API_KEY: '<YOUR_KEY>',
        MISTRAL_API_KEY: 'mistral-live-key',
        MISTRAL_MODEL: 'mistral-large-latest',
    })
    const recommendation = JSON.parse(result.stdout) as {
        provider: string
        model: string
    }

    assert.equal(result.status, 0)
    assert.equal(recommendation.provider, 'mistral')
    assert.equal(recommendation.model, 'mistral-large-latest')
})

test('provider recommendation falls back to ollama when no cloud credential is configured', () => {
    const result = runTsxScript('scripts/provider-recommend.ts', [], {
        OLLAMA_MODEL: 'llama3.2:3b',
    })
    const recommendation = JSON.parse(result.stdout) as {
        provider: string
        model: string
    }

    assert.equal(result.status, 0)
    assert.equal(recommendation.provider, 'ollama')
    assert.equal(recommendation.model, 'llama3.2:3b')
})

test('provider bootstrap rejects an unsupported provider id', () => {
    const result = runTsxScript('scripts/provider-bootstrap.ts', ['--provider', 'invalid-provider'], {})

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Unsupported provider: invalid-provider/)
})

test('provider launch seeds the workspace provider profile for fast ollama startup', async () => {
    const workspaceDir = await mkdtemp(join(tmpdir(), 'myhiss-provider-launch-'))

    try {
        const result = spawnSync(
            process.execPath,
            [join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), join(process.cwd(), 'scripts/provider-launch.ts'), 'ollama', '--fast'],
            {
                cwd: workspaceDir,
                env: process.env,
                encoding: 'utf8',
            },
        )

        assert.equal(result.status, 0)
        assert.match(result.stdout, /Provider profile ready: Ollama/)
        assert.match(result.stdout, /model: llama3\.2:3b/)

        const profile = JSON.parse(await readFile(join(workspaceDir, '.myhiss/provider-profile.json'), 'utf8')) as {
            provider: string
            model: string
        }
        assert.equal(profile.provider, 'ollama')
        assert.equal(profile.model, 'llama3.2:3b')
    } finally {
        await rm(workspaceDir, { recursive: true, force: true })
    }
})

test('provider connectivity script accepts every configured provider id without local validation rejection', async () => {
    const { providerConfigs } = await loadProviderRuntime()
    const env = {
        ANTHROPIC_API_KEY: 'anthropic-key',
        XAI_API_KEY: 'xai-key',
        GOOGLE_API_KEY: 'google-key',
        OPENAI_API_KEY: 'openai-key',
        DEEPSEEK_API_KEY: 'deepseek-key',
        GROQ_API_KEY: 'groq-key',
        MISTRAL_API_KEY: 'mistral-key',
        OPENROUTER_API_KEY: 'openrouter-key',
    }

    for (const provider of providerConfigs) {
        const result = runTsxScript(
            'scripts/provider-connectivity.ts',
            ['--provider', provider.id, '--base-url', 'http://127.0.0.1:9', '--json'],
            env,
        )

        assert.equal(/Unsupported provider for connectivity test/.test(result.stderr), false)
        assert.equal(/Missing .* connectivity test/.test(result.stderr), false)
    }
})
