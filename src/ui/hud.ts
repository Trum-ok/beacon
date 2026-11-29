// HUD ночи в стиле «Лоция» (#131): без плашек, текст на мягкой тени. Сверху — «Курс ночи»: кораблик идёт по
// пунктирной дуге от вечера (луна, слева) к рассвету (справа), за ним янтарный след, точки — смена этапа.
// Слева — пауза в тонком кружке и «⚓ N», справа — погода словом и минуты до рассвета. Название этапа
// ведёт себя как сама погода («погода в надписях»). Меню паузы: «Продолжить» → `continueNight()` → `recenter`,
// «Новая ночь» → `startNight()`.
import { bus, type Stage } from "../core/events"
import { continueNight, NIGHT_LENGTH, pauseNight, startNight, STAGES } from "../core/night"
import { docked, flash, nightTime, phase, stage } from "../core/state"
import { C, caps, FONT, ICON, SHADE, Shaded, SIZE, TEXT, TRACK, W } from "./theme"

/** Боковой отступ от края: вырез в горизонтали (`comfort-*`), но не меньше 48 px — под большим пальцем. */
const SIDE_L = "max(comfort-left, 48px)"
const SIDE_R = "max(comfort-right, 48px)"
// Без плашек и ореолов: радиальный градиент desktop-хост рисует тёмным прямоугольником. Подписи держат
// тень текста (`Shaded` / `shadeCopies` темы) и общий верхний градиент (`scrim`).

/** Что всплывает при смене этапа: название и одна строка — какая сила пришла. */
const STAGE_CARD: Record<Stage, [string, string]> = {
  calm: ["Тихо", "вечер, залив спокоен"],
  fog: ["Туман", "скалы видны, только пока на них светишь"],
  rain: ["Дождь", "течение сносит тех, кто без света"],
  storm: ["Шторм", "молния на миг покажет весь залив"],
  dawn: ["Рассвет", "ещё немного — и утро"],
}

/** Погода словом в правом верху и в меню паузы (прописными вразрядку) и её иконка. */
const WEATHER: Record<Stage, string> = { calm: "тихо", fog: "туман", rain: "дождь", storm: "шторм", dawn: "рассвет" }
const STAGE_ICON: Record<Stage, SvgSource> = {
  calm: ICON.calm, fog: ICON.fog, rain: ICON.rain, storm: ICON.storm, dawn: ICON.dawn,
}

/** Карточка этапа, с часов ночи: появляется за `fadeIn`, держится `hold` на полной яркости, гаснет за `fadeOut`. */
const CARD = { fadeIn: 0.4, hold: 3.6, fadeOut: 0.6 }
/** Шторм держится короче: первая молния — через 3 с после начала шторма (`LIGHTNING.lead` в `core/night.ts`),
 *  к ней карточка уже ушла и не закрывает залив. 0,4 + 1,8 + 0,6 = 2,8 с. */
const CARD_HOLD: Partial<Record<Stage, number>> = { storm: 1.8 }

/** Прозрачность по возрасту `age` (с часов ночи): 0 → 1 → держится `hold` → 0; ступенями по 0,05. */
const fadeK = (age: number, hold: number): number => {
  if (!(age >= 0)) return 0
  const k = age < CARD.fadeIn ? age / CARD.fadeIn : Math.max(0, 1 - (age - CARD.fadeIn - hold) / CARD.fadeOut)
  return Math.round(Math.min(1, k) * 20) / 20
}

const TAU = Math.PI * 2
const f2 = (v: number): string => v.toFixed(2)

// ——— «Курс ночи»: дуга от вечера к рассвету ———

/** Дуга — квадратичная кривая в боксе `ARC.w × ARC.h`: концы `(0, y0)` и `(w, y0)`, вершина — контрольная
 *  точка `(w/2, yc)`; x идёт по дуге равномерно, поэтому след — тот же путь, обрезанный по ширине. */
const ARC = { w: 420, h: 64, y0: 50, yc: -14 }
const arcY = (t: number): number => ARC.y0 * (1 - t) * (1 - t) + 2 * ARC.yc * (1 - t) * t + ARC.y0 * t * t
/** Наклон кораблика по касательной, градусы. */
const arcDeg = (t: number): number => (Math.atan2(2 * (ARC.yc - ARC.y0) * (1 - 2 * t), ARC.w) * 180) / Math.PI
const arcPath = `M0 ${ARC.y0}Q${ARC.w / 2} ${ARC.yc} ${ARC.w} ${ARC.y0}`
const svg = (w: number, h: number, body: string, vb = `0 0 ${w} ${h}`): SvgSource =>
  SvgSource(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}">${body}</svg>`)
const ARC_DASH = svg(ARC.w, ARC.h,
  `<path d="${arcPath}" fill="none" stroke="#eee4cb" stroke-opacity=".5" stroke-width="1.4" stroke-dasharray="2 5" stroke-linecap="round"/>`)
const ARC_TRAIL = svg(ARC.w, ARC.h,
  `<path d="${arcPath}" fill="none" stroke="#f2b84b" stroke-width="2" stroke-linecap="round"/>`)
/** Кораблик под парусом с янтарным ореолом и бурунчиком за кормой; центр картинки — точка на дуге. */
const SHIP = svg(60, 40,
  `<ellipse cx="0" cy="0" rx="20" ry="14" fill="#f2b84b" fill-opacity=".16"/>` +
    `<path d="M-22 5h6M-26 1h7" stroke="#eee4cb" stroke-opacity=".55" stroke-width="1.3" stroke-linecap="round"/>` +
    `<g transform="translate(0 -2)"><path d="M-10 3h20l-4 5h-12z" fill="#f2b84b" stroke="#1a2b52" stroke-width=".8"/>` +
    `<path d="M0 3v-14" stroke="#eee4cb" stroke-width="1.4"/><path d="M0.8 -10l8 11h-8z" fill="#eee4cb"/>` +
    `<path d="M-0.8 -8l-6 9h6z" fill="#eee4cb" fill-opacity=".8"/><circle cx="0" cy="-12.5" r="1.6" fill="#f2b84b"/></g>`,
  "-30 -20 60 40")

// ——— «Погода в надписях» ———

const circles = (fill: string, op: number, cs: number[][]): string =>
  `<g fill="${fill}" opacity="${op}">${cs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g>`
/** Облачка тумана поверх слова — круглые, тремя кучками. */
const FOG_BIG = svg(300, 100,
  circles("#e2e8f1", 0.78, [[26, 76.7, 13], [41.1, 66.3, 18.7], [61.9, 69.9, 16.1], [76.7, 77.7, 10.9], [50.7, 79.8, 15.1], [65, 80.8, 11.7]]) +
    circles("#d6deea", 0.72, [[176, 83.6, 10], [187.6, 75.6, 14.4], [203.6, 78.4, 12.4], [215, 84.4, 8.4], [195, 86, 11.6], [206, 86.8, 9]]) +
    circles("#dfe5ef", 0.6, [[250, 32.2, 6], [257, 27.4, 8.6], [266.6, 29, 7.4], [273.4, 32.6, 5], [261.4, 33.6, 7], [268, 34.1, 5.4]]))
const FOG_SMALL = svg(80, 50,
  circles("#d6deea", 0.7, [[24, 30.9, 8], [33.3, 24.5, 11.5], [46.1, 26.7, 9.9], [55.2, 31.5, 6.7], [39.2, 32.8, 9.3], [48, 33.4, 7.2]]))
/** Капли дождя — два слоя тайлов: ближний ярче и мельче шагом, дальний бледнее. */
const drops = (w: number, h: number, op: number, sw: number, ps: number[][]): SvgSource =>
  SvgSource(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` + `<g stroke="#d6e4f7" stroke-opacity="${op}" stroke-width="${sw}" stroke-linecap="round" fill="none">` +
    ps.map(([x, y, l]) => `<path d="M${x} ${y}l-1.6 ${l}"/>`).join("") + `</g></svg>`)
const RAIN_NEAR = drops(40, 60, 0.85, 1.3, [[3.8, 8, 12.3], [12.1, 23.4, 10.8], [22.1, 22.3, 9.2], [34.6, 4.8, 9.5], [30, 40, 9]])
const RAIN_FAR = drops(56, 84, 0.5, 1, [[8.4, 54.9, 9.6], [24.6, 42.2, 13.7], [47.6, 27.4, 13.9], [36, 6, 10]])
/** Молния за словом. */
const BOLT = svg(30, 64,
  `<path d="M19 0L5 30h9L7 64l20-40h-9l7-24z" fill="#ffffff"/>` +
    `<path d="M12 40l-8 8M16 18l9-6" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/>`)
/** Солнце рассвета: диск и два венца лучей (длинные / короткие) — «дышат» в противофазе. */
const rays = (n: number, r0: number, r1: number, sw: number, off: number): SvgSource => {
  let p = ""
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n + off
    const c = Math.cos(a), s = Math.sin(a)
    p += `<path d="M${f2(r0 * c)} ${f2(r0 * s)}L${f2(r1 * c)} ${f2(r1 * s)}"/>`
  }
  return svg(104, 104, `<g stroke="#f2b84b" stroke-linecap="round" stroke-width="${sw}">${p}</g>`, "-52 -52 104 104")
}
const RAYS_A = rays(12, 24, 50, 2.4, 0)
const RAYS_B = rays(12, 24, 35, 1.5, Math.PI / 12)
const SUN_DISK = svg(104, 104, `<circle cx="0" cy="0" r="18" fill="#f2b84b" fill-opacity=".85"/>`, "-52 -52 104 104")

/** Молния в слове шторма: своя редкая (раз в 5 с по часам ночи) или настоящая вспышка `flash`, 0…1. */
const strike = (t: number): number => {
  const p = t % 5
  const own = p > 3.05 && p < 3.2 ? 1 : p > 3.2 && p < 3.3 ? 0.3 : p > 4.25 && p < 4.35 ? 0.8 : 0
  return Math.max(own, Math.min(1, flash.value * 2))
}

/** Слово-погода: `text` — буквы, `st` — какой этап рисовать, `size` — кегль; `big` — карточка (облачко
 *  поменьше, молния и солнце видны только у неё). Ритм — от часов ночи (`nightTime`), без
 *  `animateTo({ loop })`: бесконечная анимация у скрытого виджета стопорит flow, а ночь по сиду и сценарию
 *  идёт кадр в кадр. На паузе часы стоят — стоит и погода. */
const weatherWord = (text: () => string, st: () => Stage, size: number, big: boolean, style: object): { box: UIBox; label: UIText } => {
  const t = () => nightTime.value
  const on = (s: Stage) => () => (st() === s ? "flex" : "none")
  const color = () => {
    const s = st()
    if (s === "storm") return strike(t()) > 0.5 ? "#ffffff" : "rgba(225,226,236,0.85)"
    if (s === "rain") return "#dfe8f4"
    if (s === "fog") return "rgba(236,234,228,0.95)"
    if (s === "dawn") return C.amber
    return C.paper
  }
  // тихо — слово чуть покачивается (без отражения: перевёрнутые буквы ложились на корабли и читались глюком)
  const bob = () => (st() === "calm" ? `translateY(${f2(size * 0.04 * Math.sin((TAU * t()) / 4))}px)` : "translateY(0px)")
  const label = UIText(text).style({ ...style, fontSize: size, color, transform: bob })
  // тень текста — тёмные копии со сдвигом, качаются вместе со словом
  const shade = [[-1, 1], [1, 1], [0, 2], [0, -1]].map(([x, y]) =>
    UIText(text).style({
      ...style, fontSize: size, color: SHADE, position: "absolute", left: x, right: -x, top: y, bottom: -y, transform: bob,
    }),
  )
  const abs = { position: "absolute" as const }
  // туман — облачка плывут по слову туда-обратно
  const fog = UIImage(FOG_BIG).style({
    ...abs, left: -size * 0.3, right: -size * 0.3, top: 0, bottom: -size * 0.05, objectFit: "fill", display: on("fog"),
    opacity: big ? 1 : 0.8,
    transform: () => `translateX(${f2(size * (0.02 + 0.2 * Math.sin((TAU * t()) / 14)))}px)`,
  })
  const fogSmall = UIImage(FOG_SMALL).style({
    ...abs, left: "18%", top: size * 0.08, width: size * 0.5, height: size * 0.31, objectFit: "contain",
    display: () => (big && st() === "fog" ? "flex" : "none"),
    opacity: () => +(0.65 + 0.25 * Math.sin((TAU * t()) / 10)).toFixed(2),
    transform: () => `translateX(${f2(size * (0.08 - 0.32 * Math.sin((TAU * t()) / 10)))}px)`,
  })
  // дождь и шторм — капли двумя слоями, ровно; в шторм гуще и быстрее
  const rainy = () => st() === "rain" || st() === "storm"
  // `bgSize: "tile"` повторяет плитку в её собственном размере (h логических px, не от кегля) — сдвиг за
  // цикл ровно на h, иначе на стыке циклов капли прыгают
  const layer = (src: SvgSource, h: number, period: number) =>
    UIBox().style({
      ...abs, left: 0, right: 0, top: -h, bottom: 0, bgImage: src, bgSize: "tile",
      transform: () => `translateY(${f2(h * ((t() / (st() === "storm" ? period * 0.75 : period)) % 1))}px)`,
    })
  const rain = UIBox(layer(RAIN_FAR, 84, 1.1), layer(RAIN_NEAR, 60, 1.1)).style({
    ...abs, left: -size * 0.2, right: -size * 0.2, top: -size * (big ? 0.3 : 0.1), bottom: -size * (big ? 0.3 : 0.05), overflow: "hidden",
    display: () => (rainy() ? "flex" : "none"), opacity: () => (st() === "storm" ? 0.75 : big ? 1 : 0.7),
  })
  // шторм — изредка молния за словом
  const bolt = UIImage(BOLT).style({
    ...abs, left: "68%", top: -size * 0.7, width: size * 0.62, height: size * 1.4, objectFit: "contain",
    display: () => (big && st() === "storm" ? "flex" : "none"), opacity: () => strike(t()),
  })
  // рассвет — над словом встаёт солнце: центр неподвижен, лучи дышат
  const sunSize = Math.round(size * 1.7)
  const breathe = (ph: number) => Math.sin((TAU * t()) / 3 + ph)
  const ray = (src: SvgSource, ph: number, s0: number, ds: number, o0: number, dop: number) =>
    UIImage(src).style({
      ...abs, left: 0, top: 0, width: sunSize, height: sunSize, objectFit: "fill",
      transform: () => `scale(${f2(s0 + ds * breathe(ph))})`,
      opacity: () => +(o0 + dop * breathe(ph)).toFixed(2),
    })
  const sun = UIBox(
    ray(RAYS_A, 0, 0.97, 0.03, 0.85, 0.15),
    ray(RAYS_B, Math.PI, 0.99, 0.07, 0.72, 0.28),
    UIImage(SUN_DISK).style({ ...abs, left: 0, top: 0, width: sunSize, height: sunSize, objectFit: "fill", opacity: 0.9 }),
  ).style({
    ...abs, left: "50%", ml: -sunSize / 2, top: Math.round(size * 0.22 - sunSize / 2), width: sunSize,
    height: Math.round(sunSize * 0.46), overflow: "hidden",
    display: () => (big && st() === "dawn" ? "flex" : "none"),
  })
  // карточка — погода поверх слова; в HUD и меню паузы мелкий кегль — облачка и капли за буквами, иначе
  // съедают их («ТУМАН» без «Н»)
  const box = (big
    ? UIBox(sun, bolt, ...shade, label, rain, fog, fogSmall)
    : UIBox(rain, fog, ...shade, label)
  ).style({ position: "relative", alignItems: "center" })
  return { box, label }
}

/** Виджет HUD поверх сцены. Подключает `src/boot.ts`. */
export const mountHud = (scene: Scene): void => {
  const inNight = () => (phase.value === "night" ? "flex" : "none")

  // мягкая тень сверху — подписи и карточка этапа читаются на светлом небе и во вспышке; во всю ширину,
  // поэтому краёв не видно
  const scrim = UIWidget(UIBox().style({ flex: 1 })).style({
    top: 0, left: 0, right: 0, height: 140, pointerEvents: "none", display: inNight,
    bgGradient: "linear-gradient(to bottom, rgba(5,12,30,0.55), rgba(5,12,30,0.3) 50%, rgba(5,12,30,0))",
  })

  // ——— левый верх: пауза в тонком кружке и «⚓ N» ———
  const pauseBtn = UIButton(
    UIBox(UIImage(ICON.pause).style({ width: 16, height: 16, tintColor: C.paper, objectFit: "fill" })).style({
      width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: "rgba(238,228,203,0.65)",
      bgColor: "rgba(5,12,30,0.3)", alignItems: "center", justifyContent: "center",
    }),
  )
    .named("pause")
    .style({ width: 44, height: 44, alignItems: "center", justifyContent: "center", bgColor: "transparent", mr: 8 })
    .onClick(() => {
      pauseBtn.animateTo({ transform: ["scale(1)", "scale(0.88)", "scale(1)"], duration: 220 })
      pauseNight("menu")
    })
  // разработка и desktop: Escape / P — тоже пауза
  Input.on("keydown", (e) => {
    if (e.code === "Escape" || e.code === "KeyP") pauseNight("menu")
  })
  const dockedText = Shaded(() => `${docked.value}`, { fontFamily: FONT, fontSize: SIZE.card, fontWeight: W.medium, color: C.paper })
  dockedText.label.named("hud-docked")
  const count = UIRow(
    UIImage(ICON.anchor).style({ width: 20, height: 20, tintColor: C.paper, objectFit: "fill", mr: 6 }),
    dockedText.box,
  ).style({ alignItems: "center", px: 4, py: 6, pointerEvents: "none" })
  const left = UIWidget(UIRow(pauseBtn, count).style({ alignItems: "center" })).style({
    top: "max(safe-top, 13px)", left: SIDE_L, display: inNight,
  })

  // ——— правый верх: погода словом и минуты до рассвета ———
  const dawnAt = STAGES.find((r) => r.stage === "dawn")?.from ?? 120
  // `nightTime` пишется каждый кадр — привязки читают квантованные срезы, они меняются редко
  const secLeft = computed(() => Math.ceil(Math.max(0, dawnAt - nightTime.value)))
  const word = weatherWord(() => caps(WEATHER[stage.value]), () => stage.value, SIZE.label, false, {
    fontFamily: FONT, fontWeight: W.medium, letterSpacing: "0.12em",
  })
  word.label.named("hud-weather")
  const dawnText = Shaded(() => {
    const s = secLeft.value
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
  }, { fontFamily: FONT, fontSize: 22, fontWeight: W.medium, color: C.paper }, {
    display: () => (secLeft.value > 0 ? "flex" : "none"),
  })
  dawnText.label.named("hud-dawn")
  const right = UIWidget(
    UIRow(
      ...STAGES.map((r) =>
        UIImage(STAGE_ICON[r.stage]).style({
          width: 20, height: 20, tintColor: C.paper, objectFit: "fill", mr: 6, display: () => (stage.value === r.stage ? "flex" : "none"),
        }),
      ),
      word.box,
      UIBox().style({ width: 1, height: 20, bgColor: "rgba(238,228,203,0.45)", mx: 10, display: () => (secLeft.value > 0 ? "flex" : "none") }),
      dawnText.box,
    ).style({ alignItems: "center", py: 8 }),
  ).style({ top: "max(safe-top, 20px)", right: SIDE_R, pointerEvents: "none", display: inNight })

  // ——— «Курс ночи»: кораблик по пунктирной дуге, янтарный след, точки — смены этапа ———
  // доля ночи — пиксель по дуге: привязки обновляются, только когда кораблик сдвинулся на пиксель
  const shipT = computed(() => Math.min(1, Math.max(0, nightTime.value / NIGHT_LENGTH)))
  const px = computed(() => Math.round(ARC.w * shipT.value))
  // сам кораблик — дробно, каждый кадр: по целым пикселям он шагал рывком раз в ~0,4 с (420 px на 3 мин)
  const marks = STAGES.filter((r) => r.from > 0).map((r) => {
    const tt = r.from / NIGHT_LENGTH
    return UIBox().style({
      position: "absolute", width: 5, height: 5, borderRadius: 2.5,
      left: ARC.w * tt - 2.5, top: arcY(tt) - 2.5,
      bgColor: () => (px.value >= ARC.w * tt ? C.amber : "rgba(238,228,203,0.8)"),
    })
  })
  const arc = UIBox(
    UIImage(ARC_DASH).style({ position: "absolute", left: 0, top: 0, width: ARC.w, height: ARC.h, objectFit: "fill" }),
    UIBox(UIImage(ARC_TRAIL).style({ position: "absolute", left: 0, top: 0, width: ARC.w, height: ARC.h, objectFit: "fill" })).style({
      position: "absolute", left: 0, top: 0, height: ARC.h, width: () => px.value, overflow: "hidden",
    }),
    ...marks,
    UIImage(ICON.moon).style({ position: "absolute", left: -30, top: ARC.y0 - 10, width: 17, height: 17, tintColor: C.paper, objectFit: "fill", opacity: 0.75 }),
    UIImage(ICON.dawn).style({ position: "absolute", left: ARC.w + 6, top: ARC.y0 - 10, width: 17, height: 17, tintColor: C.amber, objectFit: "fill" }),
    UIImage(SHIP).style({
      position: "absolute", width: 60, height: 40, objectFit: "fill",
      left: () => ARC.w * shipT.value - 30,
      top: () => arcY(shipT.value) - 20,
      transform: () => `rotate(${arcDeg(shipT.value).toFixed(2)}deg)`,
    }),
  ).style({ width: ARC.w, height: ARC.h })
  const course = UIWidget(arc).style({ top: 0, left: 0, right: 0, alignItems: "center", pointerEvents: "none", display: inNight })

  // ——— карточка смены этапа — по центру сверху, под дугой, пару секунд ———
  // видимость — по часам ночи, а не по настенным: покадровый рендер ролика медленнее реального времени,
  // и анимация по `duration` проскакивала бы мимо кадров; в паузе карточка стоит вместе с ночью
  const cardStage = signal<Stage>("calm")
  const cardAt = signal(-1)
  const cardK = computed(() => fadeK(nightTime.value - cardAt.value, CARD_HOLD[cardStage.value] ?? CARD.hold))
  const cardWord = weatherWord(() => STAGE_CARD[cardStage.value][0], () => cardStage.value, 36, true, {
    fontFamily: FONT, fontWeight: W.medium, letterSpacing: "0.04em",
  })
  cardWord.label.named("hud-stage")
  const rule = () => UIBox().style({ width: 36, height: 1, bgColor: "rgba(238,228,203,0.6)", mx: 12 })
  const cardLine = Shaded(() => STAGE_CARD[cardStage.value][1], {
    ...TEXT.caption, fontSize: 17, color: C.paper, textAlign: "center",
  }, { mt: 2 })
  const card = UIColumn(
    UIRow(rule(), cardWord.box, rule()).style({ alignItems: "center" }),
    cardLine.box,
  ).style({ alignItems: "center", px: 32, py: 10, opacity: () => cardK.value })
  const stageWidget = UIWidget(card).style({
    top: 44, left: 200, right: 200, alignItems: "center", pointerEvents: "none",
    display: () => (phase.value === "night" && cardK.value > 0 ? "flex" : "none"),
  })
  bus.on("stage", (s) => {
    cardStage.value = s
    cardAt.value = nightTime.value
  })

  // ——— меню паузы — ночь стоит, залив виден под вуалью ———
  const menuBtn = (label: string, icon: SvgSource, primary: boolean) => {
    const ink = primary ? "#0c1d3c" : C.paper
    const inner = UIRow(
      UIImage(icon).style({ width: 18, height: 18, tintColor: ink, objectFit: "fill", mr: 8 }),
      UIText(caps(label)).style({ fontFamily: FONT, fontSize: 17, fontWeight: W.medium, letterSpacing: TRACK.caps, color: ink }),
    ).style({
      flex: 1, height: primary ? 38 : 44, alignItems: "center", justifyContent: "center",
      borderWidth: 1, borderColor: primary ? "#0c1d3c" : C.line,
    })
    return UIButton(inner).style({
      width: 184, height: 44, mt: 10, p: primary ? 3 : 0,
      bgColor: primary ? C.paper : "rgba(9,22,46,0.6)",
    })
  }
  const sub = weatherWord(() => caps(WEATHER[stage.value]), () => stage.value, SIZE.caption, false, {
    fontFamily: FONT, fontWeight: W.regular, letterSpacing: "0.18em",
  })
  const resume = UIWidget(
    UIColumn(
      UIText("Ночь ждёт").style({ ...TEXT.title, fontSize: SIZE.hero - 4, letterSpacing: "0.02em" }),
      UIRow(
        UIText(() => `${caps(`в гавани ${docked.value}`)} · `).style({
          fontFamily: FONT, fontSize: SIZE.caption, letterSpacing: "0.18em", color: C.muted,
        }),
        sub.box,
      ).style({ alignItems: "center", mt: 8, mb: 6 }),
      menuBtn("Продолжить", ICON.play, true).named("continue").onClick(() => continueNight()),
      menuBtn("Новая ночь", ICON.moon, false).named("restart").onClick(() => startNight()),
    ).style({
      flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", px: 32,
      bgColor: "rgba(8,16,38,0.72)",
    }),
  ).style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "paused" ? "flex" : "none"),
  })

  scene.widgets.append(scrim)
  scene.widgets.append(course)
  scene.widgets.append(left)
  scene.widgets.append(right)
  scene.widgets.append(stageWidget)
  scene.widgets.append(resume)
}
