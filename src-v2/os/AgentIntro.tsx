import { useEffect, useRef } from 'react'

// The launch animation (V2): after the loader only the wallpaper shows, then
// three small agent cursors fly in and build the desktop. Each one spawns a
// piece of the interface (menu bar, dock, widget, notifications, icons, the
// Messages window), grabs it and drags it into place. A click or a key skips
// to the end. It plays on every visit (?intro=0 skips it).

// Everything the agents place; hidden until an agent picks it up.
export const INTRO_TARGETS = '.os-menubar, .os-dock, .os-widget, .os-notif, .os-icon, .os-win'

export function shouldPlayIntro() {
  if (typeof window === 'undefined') return false
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const params = new URLSearchParams(window.location.search)
  // Deep links (?open=propr) go straight to their window; ?intro=0 skips it.
  return params.get('intro') !== '0' && !params.has('open')
}

type Agent = { name: string; color: string; ink: string }
const AGENTS: Agent[] = [
  { name: 'Layout agent', color: '#695DD4', ink: '#fff' },
  { name: 'Data agent', color: '#16C784', ink: '#06120d' },
  { name: 'Content agent', color: '#F4F4F5', ink: '#171717' },
]

// Where each piece is spawned, relative to its final place (css px), and how
// tilted it is while carried.
type Task = { selector: string; all?: boolean; from: (i: number) => [number, number]; tilt: number; wait?: number }
const PLAN: { agent: number; start: number; tasks: Task[] }[] = [
  {
    agent: 0,
    start: 0,
    tasks: [
      { selector: '.os-menubar', from: () => [0, 110], tilt: 0 },
      { selector: '.os-dock', from: () => [-60, -190], tilt: 1.5 },
    ],
  },
  {
    agent: 1,
    start: 260,
    tasks: [
      { selector: '.os-widget', from: () => [-230, 90], tilt: -3 },
      { selector: '.os-notif', all: true, from: (i) => [260, 60 + i * 30], tilt: 2.5, wait: 2400 },
    ],
  },
  {
    agent: 2,
    start: 520,
    tasks: [
      { selector: '.os-icon', all: true, from: (i) => [i % 2 ? 140 : -140, -110], tilt: -4 },
      { selector: '.os-win', from: () => [180, 140], tilt: 2 },
    ],
  },
]

const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)'
const APPROACH = 540
const SPAWN = 240
const DRAG = 760
const SETTLE = 200
const PAUSE = 700 // wallpaper alone before the first agent arrives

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

export default function AgentIntro({ onDone }: { onDone: () => void }) {
  const layer = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    const root = layer.current!
    const cursors = Array.from(root.querySelectorAll<HTMLElement>('.os-agent'))
    const running = new Set<Animation>()
    let stopped = false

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

    async function build(c: HTMLElement, el: HTMLElement, task: Task, i: number) {
      const r = el.getBoundingClientRect()
      const [dx, dy] = task.from(i)
      // The cursor grabs the piece near its top left corner.
      const gx = r.left + Math.min(48, r.width * 0.3)
      const gy = r.top + Math.min(22, r.height * 0.4)
      await travel(c, [gx + dx, gy + dy], APPROACH)
      if (stopped) return
      // Click: the piece appears under the cursor.
      await press(c, true)
      el.dataset.built = '1'
      const hold = play(
        el,
        [
          { transform: `translate(${dx}px, ${dy}px) rotate(${task.tilt}deg) scale(0.9)`, opacity: 0 },
          { transform: `translate(${dx}px, ${dy}px) rotate(${task.tilt}deg) scale(0.97)`, opacity: 1 },
        ],
        { duration: SPAWN, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards', composite: 'add' },
      )
      await hold.finished.catch(() => undefined)
      if (stopped) return
      // Drag it home, then let go: it settles to full size.
      const drag = travel(c, [gx, gy], DRAG, { el, to: [0, 0], tilt: task.tilt })
      hold.cancel()
      await drag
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

    async function runAgent(plan: (typeof PLAN)[number]) {
      const c = cursors[plan.agent]
      // Enter from the nearest screen edge, below the first piece.
      const W = window.innerWidth
      const H = window.innerHeight
      const startX = [W * 0.2, W + 40, W * 0.55][plan.agent]
      const startY = [H + 40, H * 0.35, H + 40][plan.agent]
      place(c, startX, startY)
      await sleep(plan.start)
      if (stopped) return
      play(c, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: 'forwards' })
      for (const task of plan.tasks) {
        const els = await find(task.selector, Boolean(task.all), task.wait ?? 400)
        for (let i = 0; i < els.length; i++) {
          if (stopped) return
          await build(c, els[i], task, i)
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
