import test from 'node:test'
import assert from 'node:assert/strict'

test('provider api test harness is available', () => {
    assert.equal(typeof process.version, 'string')
    assert.ok(process.version.length > 0)
})
