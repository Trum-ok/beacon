// Немые подсказки первой ночи — пиктограммы вместо текста, цепочкой «наклони → свети сюда → веди сюда»:
// - телефон внизу по центру покачивается, светлая точка над ним ходит в такт — «наклоняй, пятно идёт
//   за телефоном»; гаснет, когда пятно прошло `TILT_LEARN` м;
// - золотая двойная стрелка над потерянной лодкой и кольцо вокруг неё — «свети сюда»; гаснет, когда
//   первая лодка попала в луч;
// - пока лодка в луче — та же стрелка над воротами гавани — «веди сюда»; гаснет после первого захода;
// - на первый `glass wet` — рука машет по стеклу туда-обратно со следом — «протри»; гаснет на первый `wipe`;
// - стекло мокрое и `WIPE_NAG` с без маха (каждый раз, не раз за запуск) — та же рука и под ней «СМАХНИ»
//   (`coach-wipe-say`); гаснет на мах или `glass clear`. Лог `[evt] coach wipe-hint` / `… off`.
// Выученное помнится за запуск: на «Ещё ночь» подсказки не возвращаются (мах показывается раз за
// запуск). Единственный писатель `coach`; где цели на экране — `marks` (`scene/marks.ts`). Касания
// проходят в сцену. Лог: `[evt] coach tilt=… ship=… harbor=…`, `[evt] coach wipe` (и `… off`).
import { clock, Clock } from "../core/clock"
import { bus, evt } from "../core/events"
import { coach, fleet, marks, phase, spot, viewport } from "../core/state"
import { Shaded, SIZE, TEXT, caps } from "./theme"

/** м — сколько должно пройти пятно, чтобы наклон считался понятым. */
const TILT_LEARN = 12
/** с — пиктограмма телефона появляется не сразу: сначала глаз видит залив. */
const TILT_DELAY = 0.8

const GOLD = "#ffd58a"
const CREAM = "#f6f1e4"
const INK = "rgba(10,20,44,0.72)"

const learned = { tilt: false, ship: false, harbor: false, wipe: false }
let path = 0
let last: { x: number; z: number } | null = null
let since = 0
/** Палец машет по стеклу (до первого маха). */
let wipeOn = false
/** с — стекло залито (`glass wet`) и столько не протирали — палец и надпись «Смахни» возвращаются. Не раз
 *  за запуск: каждый раз, когда стекло долго стоит мокрым. */
const WIPE_NAG = 3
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
    let next = { tilt: false, ship: false, harbor: false, wipe: false }
    if (phase.value === "night") {
      since += clock.dt
      const s = spot.value
      if (last) path += Math.hypot(s.x - last.x, s.z - last.z)
      last = { x: s.x, z: s.z }
      if (path >= TILT_LEARN) learned.tilt = true
      const ships = fleet.value
      const anyLit = ships.some((o) => o.state === "lit")
      if (anyLit || ships.some((o) => o.state === "docked")) learned.tilt = learned.ship = true
      if (ships.some((o) => o.state === "docked")) learned.harbor = true
      if (glassWet) wetIdle += clock.dt
      setWipeSay(glassWet && wetIdle >= WIPE_NAG)
      next = {
        tilt: !learned.tilt && since >= TILT_DELAY,
        ship: !learned.ship && ships.some((o) => o.state === "lost"),
        harbor: !learned.harbor && anyLit,
        wipe: wipeOn || wipeSay.value,
      }
    }
    if (next.tilt || next.ship || next.harbor || next.wipe) beat.value += clock.dt
    const c = coach.value
    const moved = c.tilt !== next.tilt || c.ship !== next.ship || c.harbor !== next.harbor
    if (moved || c.wipe !== next.wipe) coach.value = next
    if (moved) evt("coach", `tilt=${+next.tilt}`, `ship=${+next.ship}`, `harbor=${+next.harbor}`)
  }
}

/** px — пиктограмма руки (вьюбокс SVG 1:1). */
const HAND_W = 40
const HAND_H = 58
/** Силуэт руки одним контуром: указательный вверх (кончик — (19, 2)), согнутые пальцы двумя мягкими
 *  костяшками, большой палец прижат слева, низ ладони скруглён к запястью. */
const HAND_PATH =
  "M14 8.5 C14 4.5 24 4.5 24 8.5 L24 21.5 C24 17.6 31 17.6 31 21.8 C31.2 19.2 36 19.4 36 24 L36 37.5 " +
  "C36 45.5 31 50.5 23.5 50.5 L19 50.5 C12.5 50.5 9.2 47 8 42 L4.6 33.6 C3.6 30.6 6.6 28.4 9 30.4 L14 35 Z"
/** Пиктограмма руки «Лоции»: кремовая кисть в тёмном контуре, мягкий золотой ореол по силуэту, золотая манжета у запястья, тонкие складки согнутых пальцев. */
const HAND = SvgSource(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${HAND_W}" height="${HAND_H}" viewBox="0 0 ${HAND_W} ${HAND_H}">` +
    `<path d="${HAND_PATH}" fill="none" stroke="${GOLD}" stroke-opacity="0.28" stroke-width="7" stroke-linejoin="round"/>` +
    `<path d="${HAND_PATH}" fill="none" stroke="${GOLD}" stroke-opacity="0.45" stroke-width="4" stroke-linejoin="round"/>` +
    `<path d="${HAND_PATH}" fill="${CREAM}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>` +
    // складки согнутых пальцев и ноготь — тонко, чтобы силуэт читался одним пятном
    `<g fill="none" stroke="${INK}" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round">` +
    `<path d="M24 26 C26.5 27.4 29 27.4 31 26"/><path d="M31 27.5 C32.8 28.6 34.6 28.4 36 27.2"/>` +
    `<path d="M16.6 9.6 C17.6 7.8 20.4 7.8 21.4 9.6"/></g>` +
    // манжета у запястья — золотой ободок
    `<rect x="11" y="50" width="20" height="6.5" rx="3.2" fill="${GOLD}" stroke="${INK}" stroke-width="1.4"/>` +
    `</svg>`,
)
const hand = (): UIImage => UIImage(HAND).style({ objectFit: "fill", width: HAND_W, height: HAND_H })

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
    wipeOff()
    glassWet = false
    wetIdle = 0
    setWipeSay(false)
  })
  // мах — раз за запуск: первое залитое стекло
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
  // телефон поворачивают, как фонарик (2,2 с туда-обратно): сдвиг и сжатие по ширине — повёрнут боком,
  // точка-пятно ходит в такт: повернул вправо — пятно вправо (не «руль»: rotate путал с машиной)
  const sway = () => Math.sin((TAU * beat.value) / 2.2)
  phone.style({ transform: () => `translateX(${(12 * sway()).toFixed(1)}px) scaleX(${(1 - 0.25 * Math.abs(sway())).toFixed(3)})` })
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

  // ── рука машет по стеклу туда-обратно (1,6 с), за ней светлый след ──
  const wipeHand = hand()
  const trail = UIBox().style({
    position: "absolute", left: 0, top: 0, width: 220, height: 14, borderRadius: 7,
    bgGradient: "linear-gradient(90deg, rgba(246,241,228,0), rgba(246,241,228,0.45), rgba(246,241,228,0))",
  })
  // «СМАХНИ» под пальцем — только когда стекло долго стоит мокрым (`WIPE_NAG`); в первый раз хватает маха
  const wipeText = Shaded(caps("Смахни"), { ...TEXT.label, fontSize: SIZE.title, color: GOLD, textAlign: "center" })
  wipeText.label.named("coach-wipe-say")
  // `Shaded` держит свой бокс `relative` — к низу пиктограммы его ставит обёртка
  const wipeSayBox = UIBox(wipeText.box).style({
    position: "absolute", left: 0, right: 0, top: 66, alignItems: "center", opacity: 0,
  })
  const wipeGlyph = UIBox(trail, wipeHand, wipeSayBox).named("coach-wipe").style({ width: 220, height: 100, opacity: 0 })
  const phi = () => (TAU * beat.value) / 1.6
  const sweep = () => Math.sin(phi())
  // мах мягкий: в середине быстрее, у краёв рука замедляется и чуть приподнимается («отрыв» от стекла);
  // кисть клонится по ходу маха вокруг запястья
  const eased = () => {
    const s = sweep()
    return Math.sign(s) * Math.abs(s) ** 0.75
  }
  wipeHand.style({
    position: "absolute", top: 4, transformOrigin: "50% 88%",
    left: () => Math.round(90 + 82 * eased()),
    transform: () =>
      `translateY(${(-3 * sweep() ** 2).toFixed(1)}px) rotate(${(11 * Math.cos(phi())).toFixed(1)}deg)`,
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
  scene.widgets.append(wipeW)
}
