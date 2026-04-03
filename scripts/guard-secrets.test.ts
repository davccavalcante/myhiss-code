import assert from 'node:assert/strict'
import test from 'node:test'

async function loadGuardSecrets(): Promise<typeof import('./guard-secrets.js')> {
  const moduleUrl = new URL('./guard-secrets.ts', import.meta.url).href
  return Function(`return import(${JSON.stringify(moduleUrl)})`)() as Promise<typeof import('./guard-secrets.js')>
}

test('blocks secret project paths and preserves allowed public env examples', async () => {
  const { findPathViolations, isBlockedSecretPath } = await loadGuardSecrets()
  assert.equal(isBlockedSecretPath('.env'), true)
  assert.equal(isBlockedSecretPath('.env.production'), true)
  assert.equal(isBlockedSecretPath('apps/web/.env.staging'), true)
  assert.equal(isBlockedSecretPath('.env.local'), false)
  assert.equal(isBlockedSecretPath('.env.local.example'), false)
  assert.equal(isBlockedSecretPath('.myhiss/profile.json'), true)
  assert.equal(isBlockedSecretPath('workspace/.myhiss/credentials.json'), true)
  assert.equal(isBlockedSecretPath('INFO.md'), true)
  assert.equal(isBlockedSecretPath('docs/INFO.md'), true)

  assert.deepEqual(findPathViolations(['.env', '.env.local', 'src/index.ts']), ['.env'])
})

test('detects added secret lines and ignores placeholders', async () => {
  const { findSecretLineViolations } = await loadGuardSecrets()
  const patch = [
    'diff --git a/.env b/.env',
    '+OPENAI_API_KEY=sk-real-secret',
    '+GOOGLE_API_KEY=<YOUR_KEY_HERE>',
    '+ANTHROPIC_API_KEY="placeholder"',
    '+AWS_SECRET_ACCESS_KEY=prod-secret-value',
  ].join('\n')

  const violations = findSecretLineViolations(patch)

  assert.equal(violations.length, 2)
  assert.match(violations[0] ?? '', /OPENAI_API_KEY/)
  assert.match(violations[1] ?? '', /AWS_SECRET_ACCESS_KEY/)
})

test('recognizes supported placeholder formats', async () => {
  const { isAllowedPlaceholder } = await loadGuardSecrets()
  assert.equal(isAllowedPlaceholder('<YOUR_KEY_HERE>'), true)
  assert.equal(isAllowedPlaceholder('placeholder'), true)
  assert.equal(isAllowedPlaceholder('changeme'), true)
  assert.equal(isAllowedPlaceholder('sk-live-secret'), false)
})
