import { expect, test } from 'claude-code/testing'

const MIN = 60_000
const START = Date.parse('2026-12-31T19:11:00Z')

// A session whose last request was at START. `awake` runs timers and the time of
// day together; `asleep` moves only the time of day, as a suspended laptop does.
async function setup($: any, on: any, promptCache: object | undefined) {
  // Not mock.clock: there timers and the time of day cannot drift apart.
  let now = START
  let uptime = 0
  let waits: { at: number; done: () => void }[] = []
  const wait = (_: unknown, e: { ms: number }) =>
    new Promise(resolve => waits.push({ at: uptime + e.ms, done: () => resolve({ value: undefined }) }))
  on('clock.now', () => ({ value: now }))
  on('clock.after', wait)
  on('clock.every', wait)
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, promptCache } }))
  on('agent.list', () => ({ value: [] }))
  on('command.register', () => ({ value: undefined }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  const sent: string[] = []
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await $.session.start({ source: 'startup', cwd: '/tmp' })
  return {
    sent,
    turn: () => $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't', reason: 'end_turn' }),
    awake: async (ms: number) => {
      for (let t = 0; t < ms; t += 10_000) {
        now += 10_000
        uptime += 10_000
        const due = waits.filter(w => w.at <= uptime)
        waits = waits.filter(w => w.at > uptime)
        for (const w of due) w.done()
        for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, 0))
      }
    },
    asleep: (ms: number) => { now += ms },
  }
}

const warm = { isWarm: true, ttl: '1h', expiresAt: START + 60 * MIN }

test('pings once, 50 min after the turn', async ($, on) => {
  const s = await setup($, on, warm)
  await s.turn()
  await s.awake(49 * MIN)
  expect(s.sent.length).toBe(0)
  await s.awake(2 * MIN)
  expect(s.sent.length).toBe(1)
})

test('stays silent when the laptop slept past the cache expiry', async ($, on) => {
  const s = await setup($, on, warm)
  await s.turn()
  await s.awake(20 * MIN)
  s.asleep(24 * 60 * MIN)
  await s.awake(60 * MIN)
  expect(s.sent.length).toBe(0)
})

test('pings right after waking when the cache is still warm', async ($, on) => {
  const s = await setup($, on, warm)
  await s.turn()
  await s.awake(20 * MIN)
  s.asleep(33 * MIN)
  await s.awake(1 * MIN)
  expect(s.sent.length).toBe(1)
})

test('stays silent in a session with nothing cached, such as an old one resumed', async ($, on) => {
  const s = await setup($, on, undefined)
  await s.awake(60 * MIN)
  expect(s.sent.length).toBe(0)
})
