import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'

const cwd = process.cwd()
const editPath = resolve(cwd, 'tools/e2e-fixture-edit.txt')
const patchAPath = resolve(cwd, 'tools/e2e-fixture-patch-a.txt')
const patchBPath = resolve(cwd, 'tools/e2e-fixture-patch-b.txt')
const credentialStorePath = resolve(cwd, '.myhiss/credentials.json')
const profilePath = resolve(cwd, '.myhiss/profile.json')
const providerProfilePath = resolve(cwd, '.myhiss/provider-profile.json')

async function withCleanSessionFiles(runCase) {
    const backups = []
    for (const path of [credentialStorePath, profilePath, providerProfilePath]) {
        try {
            const content = await fs.readFile(path)
            backups.push({ path, content })
            await fs.rm(path, { force: true })
        } catch { }
    }

    try {
        return await runCase()
    } finally {
        for (const path of [credentialStorePath, profilePath, providerProfilePath]) {
            await fs.rm(path, { force: true }).catch(() => { })
        }
        for (const backup of backups) {
            await fs.writeFile(backup.path, backup.content)
        }
    }
}

async function runInteractiveCaseWithCleanSession(name, steps) {
    return withCleanSessionFiles(() => runInteractiveCase(name, steps))
}

async function writeFixtures() {
    await fs.writeFile(editPath, 'LINE_1\nTARGET_TOKEN\nLINE_3\n', 'utf8')
    await fs.writeFile(patchAPath, 'PATCH_A_ORIGINAL\n', 'utf8')
    await fs.writeFile(patchBPath, 'PATCH_B_ORIGINAL\n', 'utf8')
    await fs.chmod(patchBPath, 0o644)
}

function runInteractiveCase(name, steps) {
    return new Promise((resolveCase, rejectCase) => {
        const child = spawn('npx', ['tsx', 'src/entrypoints/cli.ts'], {
            cwd,
            stdio: ['pipe', 'pipe', 'pipe'],
        })
        let stdout = ''
        let outputFull = ''
        let stderr = ''
        let stepIndex = 0

        const tryAdvance = () => {
            while (stepIndex < steps.length) {
                const token = steps[stepIndex].token
                const tokenIndex = stdout.indexOf(token)
                if (tokenIndex === -1) {
                    break
                }
                stdout = stdout.slice(tokenIndex + token.length)
                child.stdin.write(`${steps[stepIndex].input}\n`)
                stepIndex += 1
                if (stepIndex === steps.length) {
                    child.stdin.end()
                }
            }
        }

        const timer = setTimeout(() => {
            child.kill('SIGTERM')
            rejectCase(new Error(`${name}: timeout`))
        }, 30000)

        child.stdout.on('data', (chunk) => {
            const text = chunk.toString()
            process.stdout.write(text)
            outputFull += text
            stdout += text
            if (stdout.length > 100000) {
                stdout = stdout.slice(-50000)
            }
            tryAdvance()
        })

        child.stderr.on('data', (chunk) => {
            const text = chunk.toString()
            process.stderr.write(text)
            stderr += text
        })

        child.on('close', (code) => {
            clearTimeout(timer)
            if (code !== 0) {
                rejectCase(new Error(`${name}: exited with ${code}\n${stderr}`))
                return
            }
            if (stepIndex !== steps.length) {
                rejectCase(new Error(`${name}: incomplete steps ${stepIndex}/${steps.length}`))
                return
            }
            resolveCase(outputFull)
        })
    })
}

function assertIncludes(text, expected, label) {
    if (!text.includes(expected)) {
        throw new Error(`${label}: expected output to include "${expected}"`)
    }
}

function assertExcludes(text, unexpected, label) {
    if (text.includes(unexpected)) {
        throw new Error(`${label}: expected output to exclude "${unexpected}"`)
    }
}

async function run() {
    await writeFixtures()

    const applyOutput = await runInteractiveCaseWithCleanSession('apply-edit', [
        { token: 'Trust current workspace?', input: '1' },
        { token: 'Choose your theme:', input: '1' },
        { token: 'Choose your provider:', input: '3' },
        { token: 'Enter API key for Google Gemini:', input: 'DUMMY_GEMINI_KEY_TEST_ONLY' },
        { token: 'Choose approval mode:', input: '1' },
        { token: 'Prompt >', input: 'edit tools/e2e-fixture-edit.txt :: TARGET_TOKEN => REPLACED_TOKEN' },
        { token: 'Choose review action:', input: '1' },
        { token: 'Prompt >', input: '/exit' },
    ])
    assertIncludes(applyOutput, 'Provider selected: Google Gemini', 'apply-edit')
    assertIncludes(applyOutput, 'Credential status: captured in this session and saved locally', 'apply-edit')
    assertIncludes(applyOutput, 'File updated:', 'apply-edit')
    assertExcludes(applyOutput, 'Workspace trusted. Starting first-run setup.', 'apply-edit')
    const afterApply = await fs.readFile(editPath, 'utf8')
    if (!afterApply.includes('REPLACED_TOKEN')) {
        throw new Error('apply-edit: file was not updated')
    }

    const resumeOutput = await withCleanSessionFiles(async () => {
        const firstRunOutput = await runInteractiveCase('saved-profile-initial', [
            { token: 'Trust current workspace?', input: '1' },
            { token: 'Choose your theme:', input: '1' },
            { token: 'Choose your provider:', input: '3' },
            { token: 'Enter API key for Google Gemini:', input: 'DUMMY_GEMINI_KEY_TEST_ONLY' },
            { token: 'Choose approval mode:', input: '1' },
            { token: 'Prompt >', input: '/exit' },
        ])
        const secondRunOutput = await runInteractiveCase('saved-profile-resume', [
            { token: 'Trust current workspace?', input: '1' },
            { token: 'Saved workspace profile found. Continue with existing setup?', input: '1' },
            { token: 'Prompt >', input: '/exit' },
        ])
        return `${firstRunOutput}\n${secondRunOutput}`
    })
    assertIncludes(resumeOutput, 'Configuration source: saved workspace profile', 'saved-profile-resume')
    assertIncludes(resumeOutput, 'Credential status: loaded from local credential store', 'saved-profile-resume')

    const rejectOutput = await runInteractiveCaseWithCleanSession('reject-edit', [
        { token: 'Trust current workspace?', input: '1' },
        { token: 'Choose your theme:', input: '1' },
        { token: 'Choose your provider:', input: '3' },
        { token: 'Enter API key for Google Gemini:', input: 'DUMMY_GEMINI_KEY_TEST_ONLY' },
        { token: 'Choose approval mode:', input: '1' },
        { token: 'Prompt >', input: 'edit tools/e2e-fixture-edit.txt :: REPLACED_TOKEN => SHOULD_NOT_APPLY' },
        { token: 'Choose review action:', input: '2' },
        { token: 'Prompt >', input: '/exit' },
    ])
    assertIncludes(rejectOutput, 'File edit rejected.', 'reject-edit')
    const afterReject = await fs.readFile(editPath, 'utf8')
    if (afterReject.includes('SHOULD_NOT_APPLY')) {
        throw new Error('reject-edit: reject path changed file')
    }

    const reviseOutput = await runInteractiveCaseWithCleanSession('revise-edit', [
        { token: 'Trust current workspace?', input: '1' },
        { token: 'Choose your theme:', input: '1' },
        { token: 'Choose your provider:', input: '3' },
        { token: 'Enter API key for Google Gemini:', input: 'DUMMY_GEMINI_KEY_TEST_ONLY' },
        { token: 'Choose approval mode:', input: '1' },
        { token: 'Prompt >', input: 'edit tools/e2e-fixture-edit.txt :: REPLACED_TOKEN => SHOULD_NOT_APPLY' },
        { token: 'Choose review action:', input: '3' },
        { token: 'Revised edit command >', input: 'edit tools/e2e-fixture-edit.txt :: REPLACED_TOKEN => REVISED_TOKEN' },
        { token: 'Choose review action:', input: '1' },
        { token: 'Prompt >', input: '/exit' },
    ])
    assertIncludes(reviseOutput, 'File updated:', 'revise-edit')
    const afterRevise = await fs.readFile(editPath, 'utf8')
    if (!afterRevise.includes('REVISED_TOKEN')) {
        throw new Error('revise-edit: revised apply did not update file')
    }

    await fs.chmod(patchBPath, 0o444)
    try {
        const rollbackOutput = await runInteractiveCaseWithCleanSession('patch-rollback', [
            { token: 'Trust current workspace?', input: '1' },
            { token: 'Choose your theme:', input: '1' },
            { token: 'Choose your provider:', input: '3' },
            { token: 'Enter API key for Google Gemini:', input: 'DUMMY_GEMINI_KEY_TEST_ONLY' },
            { token: 'Choose approval mode:', input: '1' },
            {
                token: 'Prompt >',
                input: 'patch tools/e2e-fixture-patch-a.txt :: PATCH_A_ORIGINAL => PATCH_A_CHANGED ;; tools/e2e-fixture-patch-b.txt :: PATCH_B_ORIGINAL => PATCH_B_CHANGED',
            },
            { token: 'Choose patch action:', input: '1' },
            { token: 'Prompt >', input: '/exit' },
        ])
        assertIncludes(rollbackOutput, 'Patch failed during apply. Previous file states were restored.', 'patch-rollback')
        const patchAAfter = await fs.readFile(patchAPath, 'utf8')
        const patchBAfter = await fs.readFile(patchBPath, 'utf8')
        if (!patchAAfter.includes('PATCH_A_ORIGINAL')) {
            throw new Error('patch-rollback: rollback did not restore file A')
        }
        if (!patchBAfter.includes('PATCH_B_ORIGINAL')) {
            throw new Error('patch-rollback: file B changed unexpectedly')
        }
    } finally {
        await fs.chmod(patchBPath, 0o644)
    }

    console.log('\nE2E_RESULT=PASS')
}

run().catch(async (error) => {
    try {
        await fs.chmod(patchBPath, 0o644)
    } catch { }
    const message = error instanceof Error ? error.message : String(error)
    console.error(`\nE2E_RESULT=FAIL\n${message}`)
    process.exit(1)
})
