import { join, posix } from 'path'
import { pathToFileURL } from 'url'

export function getDistImportSpecifier(baseDir) {
  if (/^[A-Za-z]:\\/.test(baseDir)) {
    const normalizedBaseDir = baseDir.replaceAll('\\', '/')
    const distPath = posix.join(normalizedBaseDir, '..', 'dist', 'entrypoints', 'cli.js')
    return `file:///${distPath}`
  }
  const distPath = join(baseDir, '..', 'dist', 'entrypoints', 'cli.js')
  return pathToFileURL(distPath).href
}
