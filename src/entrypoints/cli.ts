import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

async function getPackageVersion(rootDir: string): Promise<string> {
    try {
        const packageJsonPath = join(rootDir, 'package.json')
        const packageJsonRaw = await readFile(packageJsonPath, 'utf8')
        const packageJson = JSON.parse(packageJsonRaw) as { version?: string }
        return packageJson.version ?? '0.0.0'
    } catch {
        return '0.0.0'
    }
}

async function main(): Promise<void> {
    const workspaceDir = resolve(process.cwd())
    const packageRootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
    const args = process.argv.slice(2)

    if (args.length === 1 && ['--version', '-v', '-V'].includes(args[0])) {
        console.log(await getPackageVersion(packageRootDir))
        return
    }

    const { runCli } = await import('../cli.js')
    await runCli(process.argv, { workspaceDir, packageRootDir })
}

main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`myhiss failed: ${message}`)
    process.exit(1)
})
