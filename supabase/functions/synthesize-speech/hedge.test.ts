import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { hedgeFirst } from './hedge.ts'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

Deno.test('hedgeFirst returns primary when it wins before the hedge', async () => {
  let backupCalls = 0
  const result = await hedgeFirst(
    async () => 'primary',
    async () => {
      backupCalls += 1
      return 'backup'
    },
    40,
  )
  await delay(60)
  assertEquals(result, 'primary')
  assertEquals(backupCalls, 0)
})

Deno.test('hedgeFirst returns backup when primary is still pending', async () => {
  const result = await hedgeFirst(
    async () => {
      await delay(80)
      return 'primary'
    },
    async () => 'backup',
    10,
  )
  assertEquals(result, 'backup')
})

Deno.test('hedgeFirst starts backup immediately if primary fails', async () => {
  const startedAt = Date.now()
  const result = await hedgeFirst(
    async () => {
      throw new Error('primary down')
    },
    async () => 'backup',
    200,
  )
  assertEquals(result, 'backup')
  if (Date.now() - startedAt >= 150) {
    throw new Error('backup waited on the hedge timer after primary failed')
  }
})

Deno.test('hedgeFirst rejects when both providers fail', async () => {
  await assertRejects(
    () =>
      hedgeFirst(
        async () => {
          throw new Error('primary down')
        },
        async () => {
          throw new Error('backup down')
        },
        10,
      ),
    Error,
    'backup down',
  )
})
