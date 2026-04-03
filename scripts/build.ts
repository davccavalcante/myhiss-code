import { promises as fs } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

async function buildDirectory(from: string, to: string): Promise<void> {
  await fs.mkdir(to, { recursive: true })
  const entries = await fs.readdir(from, { withFileTypes: true })
  for (const entry of entries) {
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    if (entry.isDirectory()) {
      await buildDirectory(source, target)
      continue
    }
    if (!entry.isFile()) {
      continue
    }
    if (entry.name.endsWith('.test.ts')) {
      continue
    }
    if (entry.name.endsWith('.ts')) {
      const sourceText = await fs.readFile(source, 'utf8')
      const transpiled = ts.transpileModule(sourceText, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ES2022,
          esModuleInterop: true,
        },
        fileName: source,
      })
      const outputPath = target.replace(/\.ts$/, '.js')
      await fs.writeFile(outputPath, transpiled.outputText, 'utf8')
      continue
    }
    await fs.copyFile(source, target)
  }
}

async function main(): Promise<void> {
  const projectRoot = process.cwd()
  const distDir = join(projectRoot, 'dist')
  const srcDir = join(projectRoot, 'src')
  await fs.rm(distDir, { recursive: true, force: true })
  await fs.mkdir(distDir, { recursive: true })
  await buildDirectory(srcDir, distDir)
  console.log(`Build complete: ${relative(projectRoot, srcDir)} transpiled to ${relative(projectRoot, distDir)}`)
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Build failed: ${message}`)
  process.exit(1)
})
