import assert from 'node:assert/strict'
import test from 'node:test'

import { getDistImportSpecifier } from './import-specifier.mjs'

test('builds a file URL import specifier for dist/entrypoints/cli.js', () => {
  const specifier = getDistImportSpecifier('C:\\repo\\bin')

  assert.equal(
    specifier,
    'file:///C:/repo/dist/entrypoints/cli.js',
  )
})

test('builds a file URL import specifier for a posix base directory', () => {
  const specifier = getDistImportSpecifier('/repo/bin')

  assert.equal(
    specifier,
    'file:///repo/dist/entrypoints/cli.js',
  )
})
