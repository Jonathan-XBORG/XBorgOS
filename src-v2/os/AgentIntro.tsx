import { useEffect, useRef } from 'react'

// The launch animation (V2): right after the loader, three small agent
// cursors finish the desktop. The menu bar, dock and icons are already there;
// one agent pulls the notifications in from the left edge of the screen,
// another pulls the XBG widget in from the right, and the third clicks
// Messages in the dock to open the chat. A click or a key skips to the end.
// It plays on every visit (?intro=0 skips it).

// The pieces the agents bring in; hidden until an agent grabs them.
export const INTRO_TARGETS = '.os-widget, .os-notif'

export function shouldPlayIntro() {
  if (typeof window === 'undefined') return false
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const params = new URLSearchParams(window.location.search)
  // Deep links (?open=propr) go straight to their window; ?intro=0 skips it.
  return params.get('intro') !== '0' && !params.has('open')
}

type Agent = { name: string; color: string; ink: string }
const AGENTS: Agent[] = [
  { name: 'Content agent', color: '#695DD4', ink: '#fff' },
  { name: 'Data agent', color: '#16C784', ink: '#06120d' },
  { name: 'Chat agent', color: '#F4F4F5', ink: '#171717' },
]

type Task =
  // Pull a piece in from outside the screen, on the given side.
  | { kind: 'pull'; selector: string; all?: boolean; side: 'left' | 'right'; tilt: number; wait?: number }
  // Click something (the dock's Messages tile).
  | { kind: 'click'; selector: string }
const PLAN: { agent: number; start: number; from: 'left' | 'right' | 'bottom'; tasks: Task[] }[] = [
  { agent: 0, start: 0, from: 'left', tasks: [{ kind: 'pull', selector: '.os-notif', all: true, side: 'left', tilt: -2, wait: 2400 }] },
  { agent: 1, start: 150, from: 'right', tasks: [{ kind: 'pull', selector: '.os-widget', side: 'right', tilt: 2.5 }] },
  { agent: 2, start: 500, from: 'bottom', tasks: [{ kind: 'click', selector: '[data-dock="chat"]' }] },
]

const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)'
const APPROACH = 560
const REACH = 220
const DRAG = 820
const SETTLE = 200
const PAUSE = 80 // the loader is gone: start almost at once
const EDGE = 8 // css px the cursor reaches past the screen edge
const PEEK = 26 // css px of the piece showing when it is grabbed

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms))

// An element can mount a little late (the notifications arrive one by one).
async function find(selector: string, all: boolean, wait: number) {
  const until = performance.now() + wait
  for (;;) {
    const list = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((el) => !el.dataset.built)
    if (list.length || performance.now() > until) return all ? list : list.slice(0, 1)
    await sleep(60)
  }
}

export default function AgentIntro({ onDone, onOpenChat }: { onDone: () => void; onOpenChat: () => void }) {
  const layer = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  done.current = onDone
  const open = useRef(onOpenChat)
  open.current = onOpenChat

  useEffect(() => {
    const root = layer.current!
    const cursors = Array.from(root.querySelectorAll<HTMLElement>('.os-agent'))
    const running = new Set<Animation>()
    let stopped = false
    let clicked = false

    const play = (el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
      const a = el.animate(frames, opts)
      running.add(a)
      a.finished.then(
        () => running.delete(a),
        () => running.delete(a),
      )
      return a
    }
    const pos = new Map<HTMLElement, [number, number]>()
    const at = (c: HTMLElement) => pos.get(c) ?? [0, 0]
    const place = (c: HTMLElement, x: number, y: number) => {
      pos.set(c, [x, y])
      c.style.transform = `translate(${x}px, ${y}px)`
    }

    // Moves a cursor along a gentle curve, and the carried piece with it.
    async function travel(
      c: HTMLElement,
      to: [number, number],
      ms: number,
      carry?: { el: HTMLElement; to: [number, number]; tilt: number },
    ) {
      const [x0, y0] = at(c)
      const [x1, y1] = to
      // A sideways bend at the middle of the path.
      const bend = Math.min(60, Math.hypot(x1 - x0, y1 - y0) * 0.12)
      const len = Math.hypot(x1 - x0, y1 - y0) || 1
      const mx = (x0 + x1) / 2 + (-(y1 - y0) / len) * bend
      const my = (y0 + y1) / 2 + ((x1 - x0) / len) * bend
      const opts: KeyframeAnimationOptions = { duration: ms, easing: EASE, fill: 'forwards' }
      const moves = [
        play(
          c,
          [
            { transform: `translate(${x0}px, ${y0}px)` },
            { transform: `translate(${mx}px, ${my}px)`, offset: 0.5 },
            { transform: `translate(${x1}px, ${y1}px)` },
          ],
          opts,
        ),
      ]
      if (carry) {
        // The piece keeps the same offset from the cursor all the way.
        const [ex, ey] = carry.to
        const ox = ex - x1
        const oy = ey - y1
        moves.push(
          play(
            carry.el,
            [
              { transform: `translate(${x0 + ox}px, ${y0 + oy}px) rotate(${carry.tilt}deg) scale(0.97)` },
              { transform: `translate(${mx + ox}px, ${my + oy}px) rotate(${carry.tilt * 0.6}deg) scale(0.97)`, offset: 0.5 },
              { transform: `translate(${x1 + ox}px, ${y1 + oy}px) rotate(0deg) scale(0.97)` },
            ],
            { ...opts, composite: 'add' },
          ),
        )
      }
      await Promise.all(moves.map((m) => m.finished.catch(() => undefined)))
      place(c, x1, y1)
      moves[0].cancel()
    }

    const press = (c: HTMLElement, down: boolean) =>
      play(c.querySelector('.os-agent-arrow')!, [{ transform: `scale(${down ? 1 : 0.82})` }, { transform: `scale(${down ? 0.82 : 1})` }], {
        duration: 140,
        easing: 'ease-out',
        fill: 'forwards',
      }).finished.catch(() => undefined)

    async function pull(c: HTMLElement, el: HTMLElement, side: 'left' | 'right', tilt: number) {
      const r = el.getBoundingClientRect()
      const W = window.innerWidth
      // The cursor holds the piece by the edge that comes in first.
      const gx = side === 'left' ? r.right - PEEK - EDGE : r.left + PEEK + EDGE
      const gy = r.top + Math.min(24, r.height * 0.4)
      const inside = side === 'left' ? 12 : W - 12
      const outside = side === 'left' ? -EDGE : W + EDGE
      // Go to the edge, reach out past it and grab.
      await travel(c, [inside, gy], APPROACH)
      if (stopped) return
      await travel(c, [outside, gy], REACH)
      if (stopped) return
      await press(c, true)
      if (stopped) return
      // Pull it in and let go.
      el.dataset.built = '1'
      await travel(c, [gx, gy], DRAG, { el, to: [0, 0], tilt })
      if (stopped) return
      // Swap the drag for the settle in the same frame, so nothing jumps.
      for (const a of el.getAnimations()) if (running.has(a)) a.cancel()
      play(el, [{ transform: 'scale(0.97)' }, { transform: 'scale(1.012)', offset: 0.6 }, { transform: 'scale(1)' }], {
        duration: SETTLE,
        easing: 'ease-out',
        composite: 'add',
      })
      await press(c, false)
    }

    async function click(c: HTMLElement, el: HTMLElement) {
      const r = el.getBoundingClientRect()
      await travel(c, [r.left + r.width * 0.45, r.top + r.height * 0.45], APPROACH + 160)
      if (stopped) return
      await press(c, true)
      if (stopped) return
      clicked = true
      open.current()
      await press(c, false)
      await sleep(250)
    }

    async function runAgent(plan: (typeof PLAN)[number]) {
      const c = cursors[plan.agent]
      // Enter from outside the screen, on the agent's side.
      const W = window.innerWidth
      const H = window.innerHeight
      const start: Record<string, [number, number]> = { left: [-30, H * 0.55], right: [W + 30, H * 0.6], bottom: [W * 0.5, H + 30] }
      place(c, ...start[plan.from])
      await sleep(plan.start)
      if (stopped) return
      play(c, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' })
      for (const task of plan.tasks) {
        if (task.kind === 'click') {
          const [el] = await find(task.selector, false, 400)
          if (el) await click(c, el)
          continue
        }
        const els = await find(task.selector, Boolean(task.all), task.wait ?? 400)
        for (const el of els) {
          if (stopped) return
          await pull(c, el, task.side, task.tilt)
        }
        // A notification that arrived while the first one was carried.
        if (task.all) {
          const late = await find(task.selector, true, 200)
          for (const el of late) {
            if (stopped) return
            await pull(c, el, task.side, task.tilt)
          }
        }
      }
      if (stopped) return
      // Off it goes.
      play(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: 'forwards' })
      await travel(c, [at(c)[0] + 40, at(c)[1] + 60], 400)
    }

    function finish() {
      if (stopped) return
      stopped = true
      for (const a of Array.from(running)) a.cancel()
      document.querySelectorAll<HTMLElement>(INTRO_TARGETS).forEach((el) => (el.dataset.built = '1'))
      // Skipped before the chat agent clicked: open Messages anyway.
      if (!clicked) open.current()
      done.current()
    }

    const skip = () => finish()
    window.addEventListener('pointerdown', skip, true)
    window.addEventListener('keydown', skip, true)
    const t = window.setTimeout(() => {
      Promise.all(PLAN.map(runAgent)).then(() => window.setTimeout(finish, 150))
    }, PAUSE)

    return () => {
      window.clearTimeout(t)
      window.removeEventListener('pointerdown', skip, true)
      window.removeEventListener('keydown', skip, true)
      stopped = true
      for (const a of Array.from(running)) a.cancel()
    }
  }, [])

  return (
    <div className="os-agents" ref={layer} aria-hidden="true">
      {AGENTS.map((a) => (
        <div key={a.name} className="os-agent" style={{ opacity: 0 }}>
          <svg className="os-agent-arrow" width="18" height="20" viewBox="0 0 18 20">
            <path
              d="M1.5 1.5 L1.5 16.5 L5.6 12.7 L8.4 18.6 L11.2 17.3 L8.5 11.5 L14.3 11.5 Z"
              fill={a.color}
              stroke="#fff"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
          <span className="os-agent-tag" style={{ background: a.color, color: a.ink }}>
            {a.name}
          </span>
        </div>
      ))}
    </div>
  )
}
