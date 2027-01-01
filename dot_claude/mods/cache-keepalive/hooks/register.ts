import type { AgentInfo, EngineInterface, Register } from 'claude-code'

// ── Main session ────────────────────────────────────────────────────────────
// The cache TTL counts from the start of the last request, and a turn ends a bit
// after that, so 50 min after the turn ends leaves a margin under the hour.
const DELAY_MS = 50 * 60 * 1000
// Less cache life than this left is treated as expired: the request might miss it.
const MIN_LEFT_MS = 60 * 1000
// Stop after this many keepalives with no prompt from you, so a session you left
// open doesn't run up cost forever (3 pings = about 2.5 hours of cover).
const MAX_UNATTENDED_PINGS = 3
const PROMPT =
  "Keepalive check (automatic, sent after 50 min idle): what's the status of the task? " +
  'If something is still running in the background, check on it briefly and say whether it looks hung. ' +
  'If nothing is pending, reply in one line.'

// How often to compare the time of day with `dueAt` (and to check subagents). Not one
// long timer: timers stand still while the laptop sleeps, and the cache doesn't.
const POLL_MS = 20 * 1000

// ── Subagents ───────────────────────────────────────────────────────────────
// Subagents are never messaged: a warm woke agents that had already handed back
// (kept alive by a leftover Monitor) and made them resend their report. Only a
// toast when a busy agent's cache runs out mid-run.

const ttlMs = (ttl: '5m' | '1h') => (ttl === '1h' ? 3_600_000 : 300_000)

// Module state; a reload starts it over (session.start re-arms everything).
let poller: { cancel: () => void } | undefined
let pings = 0
// When the next keepalive is due, by the time of day; undefined when none is.
let dueAt: number | undefined
let enabled = true
// Busy agents already warned about, per request (`<id>:<at>`), so each warns once.
const warned = new Set<string>()

function hhmm(ms: number) {
  return new Date(ms).toTimeString().slice(0, 8)
}

function mins(ms: number) {
  const s = Math.round(ms / 1000)
  return `${s < 0 ? '-' : ''}${Math.floor(Math.abs(s) / 60)}m${String(Math.abs(s) % 60).padStart(2, '0')}s`
}

async function arm($: EngineInterface) {
  dueAt = undefined
  if (!enabled || pings >= MAX_UNATTENDED_PINGS) return
  dueAt = (await $.clock.now()) + DELAY_MS
}

async function pollMain($: EngineInterface) {
  const due = dueAt
  if (due === undefined || (await $.clock.now()) < due) return
  const cache = (await $.session.usage()).promptCache
  const left = (cache?.expiresAt ?? 0) - (await $.clock.now())
  // A prompt, /keepalive or an overlapping poll got here first.
  if (dueAt !== due) return
  dueAt = undefined
  // Already cold (slept through the expiry, or an old session resumed): a ping would
  // write the whole context to the cache again. Stay quiet until the next turn.
  if (left < MIN_LEFT_MS) return
  pings++
  void $.prompt.submit({ text: PROMPT })
}

function describe(a: AgentInfo, now: number) {
  const r = a.lastRequest
  const cache = r?.cacheTtl ? `ttl ${r.cacheTtl}, left ${mins(r.at + ttlMs(r.cacheTtl) - now)}` : 'no cache info'
  return `  ${a.name ?? a.description} [${a.id}] ${a.status}, ${cache}`
}

async function pollAgents($: EngineInterface) {
  if (!enabled) return
  const now = await $.clock.now()
  for (const a of await $.agent.list()) {
    const r = a.lastRequest
    if (!r?.cacheTtl) continue
    const left = r.at + ttlMs(r.cacheTtl) - now
    // Say once when a busy agent's cache runs out mid-run, the sign of a long
    // foreground command or a hang.
    if (a.status === 'running' && left <= 0 && !warned.has(`${a.id}:${r.at}`)) {
      warned.add(`${a.id}:${r.at}`)
      $.ui.toast(`${a.name ?? a.description}: ${r.cacheTtl} cache expired mid-run (busy ${mins(now - r.at)}); long command or hung?`)
    }
  }
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'keepalive', description: 'Cache keepalive: on | off | status' })
    await arm($)
    poller?.cancel()
    poller = $.clock.every(POLL_MS, () => {
      void pollMain($)
      void pollAgents($)
    })
    return next(e)
  })

  on('command.run', { command: 'keepalive' }, async ($, e) => {
    const arg = String(e.args ?? '').trim()
    if (arg === 'off') { enabled = false; dueAt = undefined; return { text: 'Keepalive off.' } }
    if (arg === 'on') { enabled = true; pings = 0; await arm($); return { text: `Keepalive on, fires at ${hhmm(dueAt ?? 0)}.` } }
    const now = await $.clock.now()
    const agents = await $.agent.list()
    const lines = [
      `Keepalive ${enabled ? 'on' : 'off'}, ${dueAt !== undefined ? `armed, fires at ${hhmm(dueAt)}` : 'idle'}, ${pings}/${MAX_UNATTENDED_PINGS} unattended pings used.`,
      agents.length ? 'Agents:' : 'No subagents.',
      ...agents.map(a => describe(a, now)),
    ]
    return { text: lines.join('\n') }
  })

  // Real activity resets the unattended budgets: a prompt you typed (terminal or
  // phone), a background task or subagent waking the main session, or a /loop or
  // scheduled task firing. Our own keepalive prompt (origin 'plugin') doesn't.
  on('prompt.submit', async ($, e, next) => {
    const kind = e.origin?.kind
    if (kind === 'composer' || kind === 'bridge' || kind === 'task-notification' || kind === 'scheduled-trigger') {
      pings = 0
    }
    dueAt = undefined
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    // Only the main session's turns: a subagent's has agentId.
    if (!e.agentId) await arm($)
    return result
  })
}
