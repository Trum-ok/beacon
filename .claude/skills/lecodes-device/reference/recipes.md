# Рецепты: детектор «взял / положил», шов для тестов, рекап, панорама

Весь код ниже — дословно из проектов, на которых прогнаны `npx -y -p typescript tsc --noEmit`
(чисто) и `lecodes test` (зелёный) 2026-11-24, lecodes-cli 2.14.3, headless. Мутация
`holdUp: 0.4 → 0.1` роняет `pickup.flow.json` на шаге «Взял: 0» — тест действительно ловит ложное
срабатывание. На телефоне НЕ запускалось: пороги в `PICKUP` — стартовые, подобрать на устройстве.

Раскладка (по `api/cookbook/project-architecture.md`: устройство → структура → логика):

```
main.ts            цикл, UI, события [evt], метки времени
src/pickup.ts      чистая логика детектора — без SDK, тестируется чем угодно
src/sensors.ts     ЕДИНСТВЕННЫЙ файл, читающий device.motion; + отладочный ввод (клавиша H, кнопка)
tests/pickup.flow.json, tests/coldstart.flow.json
```

## src/pickup.ts

```ts
// src/pickup.ts — детектор «взял / положил»: чистая логика, без SDK.
// Вход — MotionSample (его заполняет sensors.ts из device.motion ИЛИ отладочный ввод).

export type MotionSample = {
  tilt: number   // sin угла наклона экрана от горизонта: √(gx²+gy²); 0 — лежит плашмя, 1 — стоит вертикально
  turn: number   // скорость поворота, рад/с (угол между соседними attitude / dt)
}
export const FLAT: Readonly<MotionSample> = Object.freeze({ tilt: 0, turn: 0 })

export const PICKUP = {
  tiltUp: 0.5,      // ≈30°: выше — «в руке» (порог входа)
  tiltDown: 0.25,   // ≈15°: ниже — «плашмя» (порог выхода; разрыв = гистерезис)
  turnMove: 0.6,    // рад/с: телефон вертят
  holdUp: 0.4,      // с: признак «в руке» должен держаться столько, чтобы считать «взял»
  holdDown: 2.0,    // с: «плашмя и неподвижно» столько, чтобы считать «положил»
} as const

export type PickupState = { held: boolean, timer: number }
export const INITIAL: PickupState = { held: false, timer: 0 }

/** Один шаг детектора. Возвращает новое состояние и событие, если сменилось. */
export const stepPickup = (
  s: PickupState, m: MotionSample, dt: number,
): { state: PickupState, event?: 'up' | 'down' } => {
  if (!s.held) {
    const inHand = m.tilt > PICKUP.tiltUp || m.turn > PICKUP.turnMove
    const timer = inHand ? s.timer + dt : 0          // вибрация/толчок короче holdUp не доживает
    return timer >= PICKUP.holdUp ? { state: { held: true, timer: 0 }, event: 'up' } : { state: { held: false, timer } }
  }
  const resting = m.tilt < PICKUP.tiltDown && m.turn < PICKUP.turnMove / 3
  const timer = resting ? s.timer + dt : 0
  return timer >= PICKUP.holdDown ? { state: { held: false, timer: 0 }, event: 'down' } : { state: { held: true, timer } }
}
```

Почему так: `tilt` = √(gx²+gy²) не зависит от поворота экрана и от недокументированного знака
`gravity.z`; гистерезис — разные пороги входа (`tiltUp`) и выхода (`tiltDown`) плюс время удержания
(`holdUp` короткое — реакция, `holdDown` длинное — не «положил», пока просто замер в руке).
Вибрация от уведомления даёт короткий всплеск `turn` при плоском телефоне — гасится `holdUp`.

## src/sensors.ts

```ts
// src/sensors.ts — устройство → MotionSample. Единственный файл, который читает device.motion.
import { FLAT, type MotionSample } from './pickup'

let prev: Quat | null = null
let debugHeld = false                                  // тумблер для веба/тестов (кнопка)
export const setDebugHeld = (v: boolean): void => { debugHeld = v }

export const startSensors = async (): Promise<boolean> => {
  const ok = await device.motion.start({ interval: 1 / 30 })   // 30 Гц хватает, меньше батареи
  console.log(`[evt] motion ${ok ? 'on' : 'off'} platform=${device.platform}`)
  return ok
}

export const readSample = (dt: number): MotionSample => {
  if (debugHeld || Input.key('KeyH')) return { tilt: 1, turn: 0 }   // H держат = «в руке»
  if (!device.motion.enabled) return FLAT
  const g = device.motion.gravity
  const a = device.motion.attitude
  const turn = prev && dt > 0 ? prev.angle(a) / dt : 0
  prev = new Quat(a)                                   // копия: не держать ссылку на живой объект
  return { tilt: Math.hypot(g.x, g.y), turn }
}
```

В релизной сборке отладочные кнопки прятать (`device.motion.available` → не показывать) или
оставить как фоллбэк «нет датчика» для веба. После отладочного удержания `prev` устаревает на кадр —
на телефоне это один выброс `turn`, `holdUp` его съедает.

## main.ts

```ts
import { INITIAL, stepPickup } from './src/pickup'
import { readSample, setDebugHeld, startSensors } from './src/sensors'

const KEY = 'trail.'                 // во viewer-приложении localStorage общий для всех проектов → префикс
let state = INITIAL
let ups = 0
let lastTick = Date.now()
let savedAt = 0
const status = UIText('Лежит').named('state')
const count = UIText('Взял: 0').named('ups')
const gapText = UIText('').named('gap')

const onWake = (gapMs: number): void => {        // экран гас / приложение было в фоне / clock-прыжок в тесте
  console.log(`[evt] gap ${Math.round(gapMs / 1000)}s`)
  gapText.text = `Пропуск ${Math.round(gapMs / 1000)} с`
  if (!device.motion.enabled) startSensors()
}

setLoop(dt => {
  const now = Date.now()
  const gap = now - lastTick
  lastTick = now
  if (gap > 5000) onWake(gap)
  if (now - savedAt > 10_000) { savedAt = now; localStorage.setItem(KEY + 'lastSeen', String(now)) }  // не в 'pause'!
  const r = stepPickup(state, readSample(dt), Math.min(dt, 0.1))   // длинный кадр не считать «держал»
  state = r.state
  if (r.event) {
    console.log(`[evt] pickup ${r.event}`)
    if (r.event === 'up') { ups++; count.text = `Взял: ${ups}`; device.vibrate('light') }
    status.text = state.held ? 'В руке' : 'Лежит'
  }
})

const last = Number(localStorage.getItem(KEY + 'lastSeen') ?? 0)   // холодный старт после убийства ОС
if (last) console.log(`[evt] cold start, away ${Math.round((Date.now() - last) / 1000)}s`)

const hold = UIButton(UIText('Взять (отладка)')).named('debug-hold').onClick(() => setDebugHeld(true))
const put = UIButton(UIText('Положить (отладка)')).named('debug-put').onClick(() => setDebugHeld(false))
UIScreen(UIColumn(status, count, gapText, hold, put).style({ gap: 12, p: 24, pt: 'comfort-top' })).named('home').open()
startSensors()
```

- Разрыв ловится в цикле, а не в `resume`: в headless `pause`/`resume` не приходят, а `clock` даёт
  ровно такой же длинный кадр, как телефон после блокировки. На устройстве `resume` всё равно
  можно слушать (recenter панорамы, `BackgroundAudio.status()`).
- `lastSeen` пишется раз в 10 с из цикла: запись в `pause` на iOS/Android сохраняется только при
  возврате и теряется, если ОС убила приложение (`docs/api/runtime/storage.md`).
- «Потихоньку» горизонтальное: `app.setOrientation('landscape')` в `src/boot.ts` (ориентация UI не
  скачет → `attitude` тоже; оба ландшафтных поворота разрешены — «вперёд» телефона от этого не зависит).

## tests/pickup.flow.json

```json
{ "name": "pickup", "steps": [
  { "frames": 5, "expect": { "log": "[evt] motion off platform=web", "text": "Лежит" } },
  { "key": "KeyH", "ms": 150 },
  { "frames": 60, "expect": { "text": "Взял: 0" } },
  { "key": "KeyH", "ms": 600, "expect": { "log": "[evt] pickup up", "text": "В руке" } },
  { "frames": 60, "expect": { "text": "В руке" } },
  { "frames": 90, "expect": { "log": "[evt] pickup down", "text": "Лежит" } },
  { "tap": "debug-hold", "expect": { "text": "Взял: 2" } },
  { "tap": "debug-put" },
  { "frames": 130, "expect": { "text": "Лежит" } },
  { "clock": "+120s" },
  { "frames": 2, "expect": { "log": "[evt] gap 120s", "text": "Пропуск 120 с" } }
] }
```

- Шаг `key` + `ms` держит клавишу столько мс фиксированными кадрами 1/60 — `Input.key('KeyH')` = true.
- «Ничего не произошло» проверяется счётчиком в тексте (`Взял: 0`): `notLog` в формате нет, а
  `expect` ждёт, пока условие выполнится, — при ложном срабатывании шаг падает по таймауту.
- `clock` — только headless: на `--sim` шаг пустой («(empty step)»).

## tests/coldstart.flow.json — ОС убила приложение в фоне

```json
{ "name": "coldstart", "clients": { "phone": {} }, "steps": [
  { "client": "phone", "frames": 5, "expect": { "text": "Лежит" } },
  { "client": "phone", "close": true },
  { "clock": "+300s" },
  { "restart": "phone" },
  { "client": "phone", "frames": 5, "expect": { "log": "[evt] cold start, away 300s" } }
] }
```

Без `close` не работает: `clock` при живом клиенте даёт кадр, цикл успевает записать свежий
`lastSeen`, и после `restart` выходит «away 0s» (проверено). `restart` сохраняет хранилище клиента.

## Панорама: камера = attitude, фоллбэк — свайп (проверено headless, 3D как JSON)

```ts
// Панорама: камера = attitude; без датчика — свайп (ev.track на сцене).
let yaw = 0, pitch = 0                                   // градусы, для фоллбэка
let useMotion = false

class Panorama extends System<'panorama'> {
  update() {
    this.scene.camera.quaternion = useMotion
      ? device.motion.attitude
      : Quat.fromEuler(pitch, yaw, 0)                    // YXZ по умолчанию: рыскание, потом тангаж
  }
}
const scene = new Scene().system(Panorama)
scene.add(Light.sun(), Mesh.box({ material: Material.lit({ color: '#4f7cff' }), position: [0, 0, -4] }))
scene.addEventListener('touchstart', ev => {
  if (useMotion) return
  const y0 = yaw, p0 = pitch
  ev.track({
    onMove: p => {
      yaw = y0 + (p.clientX - ev.clientX) * 0.25          // 0.25°/px
      pitch = Math.max(-80, Math.min(80, p0 + (p.clientY - ev.clientY) * 0.25))
    },
    onEnd: () => console.log(`[evt] look yaw=${Math.round(yaw)} pitch=${Math.round(pitch)}`),
  })
})
scene.widgets(UIWidget(
  UIButton(UIText('Вперёд')).named('recenter').onClick(() => {
    if (useMotion) device.motion.recenter(); else { yaw = 0; pitch = 0 }
    console.log('[evt] recenter')
  }),
).style({ top: 'safe-top', left: 16 }))
scene.open()

device.motion.start().then(ok => { useMotion = ok; console.log(`[evt] panorama ${ok ? 'motion' : 'swipe'}`) })
app.addEventListener('resume', () => { if (useMotion) device.motion.recenter() })
```

```json
{ "name": "pano", "steps": [
  { "frames": 5, "expect": { "log": "[evt] panorama swipe" } },
  { "drag": { "x": 100, "y": 400 }, "to": { "x": 300, "y": 440 }, "ms": 300, "expect": { "log": "[evt] look yaw=50 pitch=10" } },
  { "tap": "recenter", "expect": { "log": "[evt] recenter" } }
] }
```

- `drag` по пустому месту уходит в сцену: 200 px × 0.25 = yaw 50°, 40 px → pitch 10° (проверено).
- У `ev.track` сцены нет `claim` (тип `SurfaceTrackHandler`) — с ним TS2353, а `lecodes test` при
  этом зелёный (typecheck не делает).
- На телефоне: при `useMotion` камеру крутит датчик, `recenter()` — «смотрю сюда = вперёд».
  Камера, свет и производительность сцены — skill `lecodes-3d`.
