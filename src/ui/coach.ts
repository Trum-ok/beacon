// Немые подсказки первой ночи — пиктограммы вместо текста, цепочкой «наклони → свети сюда → веди сюда»:
// - телефон внизу по центру покачивается, светлая точка над ним ходит в такт — «наклоняй, пятно идёт
//   за телефоном»; гаснет, когда пятно прошло `TILT_LEARN` м;
// - золотая двойная стрелка над потерянной лодкой и кольцо вокруг неё — «свети сюда»; гаснет, когда
//   первая лодка попала в луч;
// - пока лодка в луче — та же стрелка над воротами гавани — «веди сюда»; гаснет после первого захода;
// - на первый `signal` — палец стучит по фонарю мигающей лодки, от касания расходится кольцо — «тапни»;
//   гаснет на первый `reply` или через `TAP_FOR` с (стрелка «свети сюда» на это время прячется);
// - на первый `glass wet` — палец машет по стеклу туда-обратно со следом — «протри»; гаснет на первый `wipe`;
// - стекло мокрое и `WIPE_NAG` с без маха (каждый раз, не раз за запуск) — тот же палец и под ним «СМАХНИ»
//   (`coach-wipe-say`); гаснет на мах или `glass clear`. Лог `[evt] coach wipe-hint` / `… off`.
// Выученное помнится за запуск: на «Ещё ночь» подсказки не возвращаются (тап и мах показываются раз за
// запуск). Единственный писатель `coach`; где цели на экране — `marks` (`scene/marks.ts`). Касания
// проходят в сцену. Лог: `[evt] coach tilt=… ship=… harbor=…`, `[evt] coach tap|wipe` (и `… off`).
import { clock, Clock } from "../core/clock"
import { bus, evt } from "../core/events"
import { coach, fleet, marks, phase, spot, viewport } from "../core/state"
import { Shaded, SIZE, TEXT, caps } from "./theme"

/** м — сколько должно пройти пятно, чтобы наклон считался понятым. */
const TILT_LEARN = 12
/** с — пиктограмма телефона появляется не сразу: сначала глаз видит залив. */
const TILT_DELAY = 0.8
/** с — сколько палец стучит по сигналу, если игрок так и не тапнул. */
const TAP_FOR = 6

const GOLD = "#ffd58a"
const CREAM = "#f6f1e4"
const INK = "rgba(10,20,44,0.72)"

const learned = { tilt: false, ship: false, harbor: false, tap: false, wipe: false }
let path = 0
let last: { x: number; z: number } | null = null
let since = 0
/** с — сколько ещё стучит палец по сигналу (0 — нет). */
let tapLeft = 0
/** Палец машет по стеклу (до первого маха). */
let wipeOn = false
/** с — стекло залито (`glass wet`) и столько не протирали — палец и надпись «Смахни» возвращаются. Не раз
 *  за запуск: каждый раз, когда стекло долго стоит мокрым. */
const WIPE_NAG = 5
/** Стекло мокрое: от `glass wet` до `glass clear`. */
let glassWet = false
/** с (игровые) — сколько стекло мокрое без маха. */
let wetIdle = 0
/** Надпись «Смахни» видна (стекло долго не протирают). */
const wipeSay = signal(false)
const setWipeSay = (on: boolean): void => {
  if (wipeSay.value === on) return
  wipeSay.value = on
  evt("coach", "wipe-hint", on ? "on" : "off")
}

const tapOff = (): void => {
  if (tapLeft <= 0) return
  tapLeft = 0
  evt("coach", "tap", "off")
}
const wipeOff = (): void => {
  if (!wipeOn) return
  wipeOn = false
  evt("coach", "wipe", "off")
}
/** с — часы покачивания пиктограмм. Идут от `clock`, пока видна хоть одна подсказка: движение — стилем от
 *  signal'а, без `animateTo({ loop })` — бесконечная анимация в headless растягивает шаги flow, а ночь по
 *  сиду и сценарию должна идти кадр в кадр. */
const beat = signal(0)
const TAU = Math.PI * 2

/** Следит, что игрок уже сделал, и пишет `coach`. Тикает после `Clock`. */
class Coach extends System<"coach"> {
  static after = [Clock]
  update(): void {
    let next = { tilt: false, ship: false, harbor: false, tap: false, wipe: false }
    if (phase.value === "night") {
      since += clock.dt
      if (tapLeft > 0 && (tapLeft -= clock.dt) <= 0) {
        tapLeft = 0
        evt("coach", "tap", "off")
      }
      const s = spot.value
      if (last) path += Math.hypot(s.x - last.x, s.z - last.z)
      last = { x: s.x, z: s.z }
      if (path >= TILT_LEARN) learned.tilt = true
      const ships = fleet.value
      const anyLit = ships.some((o) => o.state === "lit")
      if (anyLit || ships.some((o) => o.state === "docked")) learned.tilt = learned.ship = true
      if (ships.some((o) => o.state === "docked")) learned.harbor = true
      const tap = tapLeft > 0
      if (glassWet) wetIdle += clock.dt
      setWipeSay(glassWet && wetIdle >= WIPE_NAG)
      next = {
        tilt: !learned.tilt && since >= TILT_DELAY,
        // палец «тапни» стоит у мигающей лодки — стрелка «свети сюда» на это время прячется
        ship: !learned.ship && !tap && ships.some((o) => o.state === "lost"),
        harbor: !learned.harbor && anyLit,
        tap,
        wipe: wipeOn || wipeSay.value,
      }
    }
    if (next.tilt || next.ship || next.harbor || next.tap || next.wipe) beat.value += clock.dt
    const c = coach.value
    const moved = c.tilt !== next.tilt || c.ship !== next.ship || c.harbor !== next.harbor
    if (moved || c.tap !== next.tap || c.wipe !== next.wipe) coach.value = next
    if (moved) evt("coach", `tilt=${+next.tilt}`, `ship=${+next.ship}`, `harbor=${+next.harbor}`)
  }
}

/** Пиктограмма пальца: указательный вверх, ладонь и большой палец; кончик — в точке (16, 0). */
const finger = (): UIBox => {
  const part = (left: number, top: number, width: number, height: number, r: number, extra = {}): UIBox =>
    UIBox().style({
      position: "absolute", left, top, width, height, borderRadius: r, bgColor: CREAM, borderWidth: 2,
      borderColor: INK, ...extra,
    })
  return UIBox(
    part(0, 27, 13, 10, 5, { transform: "rotate(-35deg)" }),
    part(6, 22, 28, 26, 10),
    part(10, 0, 12, 32, 6),
  ).style({ width: 36, height: 50 })
}

/** Двойная золотая стрелка вниз — «сюда». Две планки буквой V, вторая — бледнее, выше. */
const chevrons = (): UIBox => {
  const v = (top: number, alpha: number): UIBox =>
    UIBox(
      UIBox().style({
        position: "absolute", left: 0, top: 6, width: 17, height: 5, borderRadius: 3, bgColor: GOLD,
        opacity: alpha, transform: "rotate(38deg)",
      }),
      UIBox().style({
        position: "absolute", left: 11, top: 6, width: 17, height: 5, borderRadius: 3, bgColor: GOLD,
        opacity: alpha, transform: "rotate(-38deg)",
      }),
    ).style({ position: "absolute", left: 0, top, width: 28, height: 18 })
  return UIBox(v(0, 0.5), v(10, 1)).style({ width: 28, height: 30 })
}

/** Стрелка с кольцом у цели: стрелка качается над точкой `top`, кольцо расходится от `y`. */
const pointer = (name: string, pick: () => { x: number; y: number; top: number } | null, ring: boolean) => {
  const arrow = chevrons()
  const halo = UIBox().style({
    position: "absolute", left: 0, top: 0, width: 44, height: 44, borderRadius: 22, borderWidth: 2,
    borderColor: GOLD, opacity: 0,
  })
  const at = () => pick() ?? { x: -100, y: -100, top: -100 }
  const arrowW = UIWidget(arrow)
    .named(name)
    .style({
      left: () => at().x - 14, top: () => at().top - 34, opacity: 0,
      display: () => (pick() ? "flex" : "none"),
    })
  const haloW = UIWidget(halo).style({
    left: () => at().x - 22, top: () => at().y - 22,
    display: () => (ring && pick() ? "flex" : "none"),
  })
  // стрелка качается вниз-вверх (1 с), кольцо расходится и тает (1,4 с)
  arrow.style({ transform: () => `translateY(${(-1 - 4 * Math.cos(TAU * beat.value)).toFixed(1)}px)` })
  const k = () => (beat.value % 1.4) / 1.4
  if (ring) {
    halo.style({ transform: () => `scale(${(0.5 + (1 - (1 - k()) ** 3)).toFixed(3)})` })
    halo.style({ opacity: () => +(0.9 * (1 - k())).toFixed(3) })
  }
  let shown = false
  effect(() => {
    const on = !!pick()
    if (on === shown) return
    shown = on
    arrowW.animateTo({ opacity: on ? 1 : 0, duration: on ? 350 : 250 })
  })
  return [haloW, arrowW]
}

/** Подсказки поверх сцены. Подключает `src/boot.ts`. */
export const mountCoach = (scene: Scene): void => {
  scene.system(Coach)
  bus.on("night", () => {
    path = 0
    last = null
    since = 0
    tapOff()
    wipeOff()
    glassWet = false
    wetIdle = 0
    setWipeSay(false)
  })
  // тап и мах — раз за запуск: первый сигнал, первое залитое стекло
  bus.on("signal", () => {
    if (learned.tap || phase.value !== "night") return
    learned.tap = true
    tapLeft = TAP_FOR
    evt("coach", "tap")
  })
  // мимо — палец стучит дальше; гаснет, когда лодка ответила
  bus.on("reply", (id) => {
    if (id !== null) tapOff()
  })
  bus.on("glass", (s) => {
    glassWet = s === "wet"
    wetIdle = 0
    if (!glassWet) setWipeSay(false)
    if (s !== "wet" || learned.wipe || phase.value !== "night") return
    learned.wipe = true
    wipeOn = true
    evt("coach", "wipe")
  })
  // мах: первый палец гаснет, счёт «долго не протирают» — заново
  bus.on("wipe", () => {
    wipeOff()
    wetIdle = 0
    setWipeSay(false)
  })
  // рассвет: дождь кончился, сигналов нет — подсказки не к месту
  bus.on("stage", (s) => {
    if (s !== "dawn") return
    tapOff()
    wipeOff()
    glassWet = false
    setWipeSay(false)
  })

  // ── телефон: качается, точка-пятно над ним ходит в такт ──
  const phone = UIBox(
    UIBox().style({ position: "absolute", left: 4, top: 8, width: 4, height: 4, borderRadius: 2, bgColor: CREAM, opacity: 0.7 }),
    UIBox().style({ position: "absolute", right: 3, top: 3, width: 8, height: 12, borderRadius: 3, bgColor: "rgba(246,241,228,0.25)" }),
  ).style({
    position: "absolute", left: 37, top: 30, width: 46, height: 26, borderRadius: 7, borderWidth: 3,
    borderColor: CREAM, bgColor: "rgba(10,20,44,0.78)",
    // мягкое тёплое свечение и тёмная тень — контур читается и на светлой воде, и на ночной (#109)
    boxShadow: "0 0 10px rgba(255,213,138,0.55), 0 2px 8px rgba(4,10,28,0.6)",
  })
  const dot = UIBox().style({
    position: "absolute", left: 52, top: 4, width: 16, height: 16, borderRadius: 8,
    bgGradient: "radial-gradient(circle, #fff6dd, #ffd58a 55%, rgba(255,213,138,0) 100%)",
    boxShadow: "0 0 12px rgba(255,213,138,0.8)",
  })
  const track = UIBox().style({
    position: "absolute", left: 22, top: 11, width: 76, height: 3, borderRadius: 1.5, bgColor: "rgba(246,241,228,0.4)",
  })
  const glyph = UIBox(track, dot, phone).named("coach-tilt").style({ width: 120, height: 60, opacity: 0 })
  // телефон качается (2,2 с туда-обратно), точка-пятно ходит в такт: наклон вправо — пятно вправо
  const sway = () => Math.sin((TAU * beat.value) / 2.2)
  phone.style({ transform: () => `rotate(${(16 * sway()).toFixed(1)}deg)` })
  dot.style({ transform: () => `translateX(${(32 * sway()).toFixed(1)}px)` })
  const tiltW = UIWidget(glyph).style({
    left: () => Math.round((viewport.value.w || 844) / 2) - 60,
    bottom: "max(safe-bottom, 14px)",
    display: () => (phase.value === "night" ? "flex" : "none"), pointerEvents: "none",
  })
  let tiltShown = false
  effect(() => {
    const on = coach.value.tilt
    if (on === tiltShown) return
    tiltShown = on
    glyph.animateTo({ opacity: on ? 1 : 0, duration: on ? 500 : 350 })
  })

  const [shipHalo, shipArrow] = pointer("coach-ship", () => marks.value.ship, true)
  const [, gateArrow] = pointer("coach-harbor", () => marks.value.gate, false)

  // ── палец стучит по фонарю сигнала: нажал — от касания расходится кольцо (такт 1,1 с) ──
  const tapAt = () => (coach.value.tap ? marks.value.signal : null)
  const tapHand = finger()
  const tapGlyph = UIBox(tapHand).named("coach-tap").style({ width: 36, height: 50, opacity: 0 })
  const ripple = UIBox().style({
    position: "absolute", left: 0, top: 0, width: 30, height: 30, borderRadius: 15, borderWidth: 2.5,
    borderColor: GOLD, opacity: 0,
  })
  const tk = () => (beat.value % 1.1) / 1.1
  // 0…0,25 — палец идёт к фонарю, 0,25 — касание, потом отходит; кольцо — с касания
  const press = () => {
    const k = tk()
    return k < 0.25 ? k / 0.25 : Math.max(0, 1 - (k - 0.25) / 0.35)
  }
  tapHand.style({
    transform: () => `translate(${(6 - 6 * press()).toFixed(1)}px, ${(10 - 10 * press()).toFixed(1)}px) scale(${(1 - 0.08 * press()).toFixed(3)})`,
  })
  const rk = () => Math.max(0, (tk() - 0.25) / 0.75)
  ripple.style({
    transform: () => `scale(${(0.4 + 1.4 * (1 - (1 - rk()) ** 2)).toFixed(3)})`,
    opacity: () => +(tk() < 0.25 ? 0 : 0.95 * (1 - rk())).toFixed(3),
  })
  // кончик пальца (16, 0) — чуть ниже и правее фонаря: сам огонь не закрыт
  const tapW = UIWidget(tapGlyph).style({
    left: () => (tapAt()?.x ?? -100) - 16 + 4, top: () => (tapAt()?.y ?? -100) + 5,
    display: () => (tapAt() ? "flex" : "none"), pointerEvents: "none",
  })
  const rippleW = UIWidget(ripple).style({
    left: () => (tapAt()?.x ?? -100) - 15, top: () => (tapAt()?.y ?? -100) - 15,
    display: () => (tapAt() ? "flex" : "none"), pointerEvents: "none",
  })
  let tapShown = false
  effect(() => {
    const on = !!tapAt()
    if (on === tapShown) return
    tapShown = on
    tapGlyph.animateTo({ opacity: on ? 1 : 0, duration: on ? 300 : 250 })
  })

  // ── палец машет по стеклу туда-обратно (1,6 с), за ним светлый след ──
  const wipeHand = finger()
  const trail = UIBox().style({
    position: "absolute", left: 0, top: 0, width: 220, height: 14, borderRadius: 7,
    bgGradient: "linear-gradient(90deg, rgba(246,241,228,0), rgba(246,241,228,0.45), rgba(246,241,228,0))",
  })
  // «СМАХНИ» под пальцем — только когда стекло долго стоит мокрым (`WIPE_NAG`); в первый раз хватает маха
  const wipeText = Shaded(caps("Смахни"), { ...TEXT.label, fontSize: SIZE.title, color: GOLD, textAlign: "center" })
  wipeText.label.named("coach-wipe-say")
  // `Shaded` держит свой бокс `relative` — к низу пиктограммы его ставит обёртка
  const wipeSayBox = UIBox(wipeText.box).style({
    position: "absolute", left: 0, right: 0, top: 58, alignItems: "center", opacity: 0,
  })
  const wipeGlyph = UIBox(trail, wipeHand, wipeSayBox).named("coach-wipe").style({ width: 220, height: 92, opacity: 0 })
  const sweep = () => Math.sin((TAU * beat.value) / 1.6)
  // палец клонится по ходу маха, след тянется за ним
  wipeHand.style({
    position: "absolute", top: 4,
    left: () => Math.round(92 + 84 * sweep()),
    transform: () => `rotate(${(14 * Math.cos((TAU * beat.value) / 1.6)).toFixed(1)}deg)`,
  })
  trail.style({
    opacity: () => +(0.35 + 0.65 * Math.abs(Math.cos((TAU * beat.value) / 1.6))).toFixed(3),
    transform: () => `translateX(${(30 * sweep()).toFixed(1)}px) scaleX(${(0.5 + 0.5 * Math.abs(Math.cos((TAU * beat.value) / 1.6))).toFixed(3)})`,
  })
  const wipeW = UIWidget(wipeGlyph).style({
    left: () => Math.round((viewport.value.w || 844) / 2) - 110,
    top: () => Math.round((viewport.value.h || 390) * 0.42) - 32,
    display: () => (phase.value === "night" && coach.value.wipe ? "flex" : "none"), pointerEvents: "none",
  })
  let wipeShown = false
  effect(() => {
    const on = coach.value.wipe
    if (on === wipeShown) return
    wipeShown = on
    wipeGlyph.animateTo({ opacity: on ? 1 : 0, duration: on ? 400 : 300 })
  })
  let sayShown = false
  effect(() => {
    const on = wipeSay.value
    if (on === sayShown) return
    sayShown = on
    wipeSayBox.animateTo({ opacity: on ? 1 : 0, duration: on ? 450 : 300 })
  })

  scene.widgets.append(tiltW)
  scene.widgets.append(shipHalo)
  scene.widgets.append(shipArrow)
  scene.widgets.append(gateArrow)
  scene.widgets.append(rippleW)
  scene.widgets.append(tapW)
  scene.widgets.append(wipeW)
}
