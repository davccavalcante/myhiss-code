import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

async function seedWorkspaceProfile(
    workspaceDir: string,
    approvalMode: 'ask-before-write' | 'read-only' | 'auto-approve' = 'ask-before-write',
): Promise<void> {
    await mkdir(join(workspaceDir, '.myhiss'), { recursive: true })
    await writeFile(
        join(workspaceDir, '.myhiss/profile.json'),
        `${JSON.stringify(
            {
                theme: 'dark',
                provider: 'gemini',
                model: 'gemini-2.5-flash',
                approvalMode,
                updatedAt: new Date().toISOString(),
            },
            null,
            2,
        )}\n`,
        'utf8',
    )
    await writeFile(
        join(workspaceDir, '.myhiss/provider-profile.json'),
        `${JSON.stringify(
            {
                provider: 'gemini',
                model: 'gemini-2.5-flash',
                updatedAt: new Date().toISOString(),
            },
            null,
            2,
        )}\n`,
        'utf8',
    )
    await writeFile(
        join(workspaceDir, '.myhiss/credentials.json'),
        `${JSON.stringify(
            {
                updatedAt: new Date().toISOString(),
                providers: {
                    gemini: {
                        apiKey: 'test-gemini-key',
                        updatedAt: new Date().toISOString(),
                    },
                },
            },
            null,
            2,
        )}\n`,
        'utf8',
    )
}

function runCliWithInput(workspaceDir: string, input: string) {
    return spawnSync(
        process.execPath,
        [join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), join(process.cwd(), 'src/entrypoints/cli.ts')],
        {
            cwd: workspaceDir,
            input,
            encoding: 'utf8',
            env: {
                ...process.env,
                GOOGLE_API_KEY: '',
                MYHISS_DEFAULT_PROVIDER: '',
                MYHISS_MODEL_OVERRIDE: '',
            },
        },
    )
}

test('cli consumes scripted stdin across onboarding and session prompts', async () => {
    const workspaceDir = await mkdtemp(join(tmpdir(), 'myhiss-cli-scripted-'))

    try {
        await seedWorkspaceProfile(workspaceDir)
        const result = runCliWithInput(workspaceDir, '1\n1\n/status\n/exit\n')

        assert.equal(result.status, 0)
        assert.match(result.stdout, /\[state:ready]/)
        assert.match(result.stdout, /Configuration source: saved workspace profile/)
        assert.match(result.stdout, /Provider startup source: provider-profile/)
        assert.match(result.stdout, /Session status/)
        assert.match(result.stdout, /Provider: Google Gemini/)
        assert.match(result.stdout, /\[state:completed]/)
    } finally {
        await rm(workspaceDir, { recursive: true, force: true })
    }
})

test('cli uses reviewing state before applying scripted file edits', async () => {
    const workspaceDir = await mkdtemp(join(tmpdir(), 'myhiss-cli-reviewing-'))

    try {
        await seedWorkspaceProfile(workspaceDir)
        const targetFile = join(workspaceDir, 'example.py')
        await writeFile(targetFile, 'print("hello")\n', 'utf8')

        const result = runCliWithInput(workspaceDir, '1\n1\nedit example.py :: hello => hi\n1\n/exit\n')

        assert.equal(result.status, 0)
        assert.match(result.stdout, /\[state:reviewing]/)
        assert.match(result.stdout, /Review file edit/)
        assert.match(result.stdout, /File updated:/)
        assert.equal(await readFile(targetFile, 'utf8'), 'print("hi")\n')
    } finally {
        await rm(workspaceDir, { recursive: true, force: true })
    }
})

test('cli blocks scripted file edits when approval mode is read-only', async () => {
    const workspaceDir = await mkdtemp(join(tmpdir(), 'myhiss-cli-readonly-'))

    try {
        await seedWorkspaceProfile(workspaceDir, 'read-only')
        const targetFile = join(workspaceDir, 'example.py')
        await writeFile(targetFile, 'print("hello")\n', 'utf8')

        const result = runCliWithInput(workspaceDir, '1\n1\nedit example.py :: hello => blocked\n/exit\n')

        assert.equal(result.status, 0)
        assert.match(result.stdout, /Read-only mode is active\. File edits are disabled\./)
        assert.equal(await readFile(targetFile, 'utf8'), 'print("hello")\n')
    } finally {
        await rm(workspaceDir, { recursive: true, force: true })
    }
})
