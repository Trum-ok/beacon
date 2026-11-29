// Знак МАЯК: слово, где «А» нарисована маяком — стены башни стали ногами буквы, перекладина — галереей,
// вершина — фонарём. Вариант «Луч»: из фонаря расходятся лучи. Остальные буквы — Yanone (`FONT`), «А» —
// SVG (`SvgSource`), геометрия — из макета «Лоция». Тот же знак на иконке LeStore (`store/icon-1024.png`).
// Читает только тему; на экраны его ставит `ui/start.ts` (загрузка — тёмный → горит, вступление — «Луч»).
import { C, FONT, W } from "./theme"

/** Геометрия «А» в единицах макета: viewBox `0 -20 56 92`, фонарь — в (28; -7.5). */
const A = { x: 0, y: -20, w: 56, h: 92, lampX: 28, lampY: -7.5 } as const
/** Лучи: viewBox шире «А» — влево до -110, вправо до 200 единиц. */
const RAYS = { x: -110, y: -30, w: 310, h: 44 } as const

/** Тело «А»-маяка: колпак, фонарь (цвет `lamp`), галерея, ноги-стены, перекладина с перилами. */
const towerXml = (lamp: string, halo: boolean, px = 1): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${A.w * px}" height="${A.h * px}" viewBox="0 0 ${A.w} ${A.h}"><g transform="translate(${-A.x} ${-A.y})">` +
  (halo
    ? `<circle cx="28" cy="-7.5" r="13" fill="${C.amber}" fill-opacity="0.18"/>` +
      `<circle cx="28" cy="-7.5" r="9" fill="${C.amber}" fill-opacity="0.28"/>`
    : "") +
  `<path d="M28 -19.5L36 -12H20z" fill="${C.paper}"/>` +
  `<rect x="22.5" y="-12" width="11" height="9" fill="${lamp}"/>` +
  `<path d="M26 -12v9M30 -12v9" stroke="#09162e" stroke-width="1.2" stroke-opacity="0.55"/>` +
  `<rect x="19" y="-3.5" width="18" height="3.5" fill="${C.paper}"/>` +
  `<path d="M22 0h12L54 72H37L28 22 19 72H2z" fill="${C.paper}"/>` +
  `<rect x="3" y="42" width="50" height="7" fill="${C.paper}"/>` +
  `<path d="M5 42v-5M11 42v-5M45 42v-5M51 42v-5M4 37h9M43 37h9" stroke="${C.paper}" stroke-width="1.4" fill="none"/>` +
  `</g></svg>`

/** Лучи из фонаря: вправо длинный и яркий, влево короче и тише; к концам гаснут. */
const raysXml = (px = 1): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${RAYS.w * px}" height="${RAYS.h * px}" viewBox="0 0 ${RAYS.w} ${RAYS.h}">` +
  `<defs>` +
  `<linearGradient id="r" x1="28" y1="0" x2="200" y2="0" gradientUnits="userSpaceOnUse">` +
  `<stop offset="0" stop-color="${C.amber}" stop-opacity="0.75"/><stop offset="1" stop-color="${C.amber}" stop-opacity="0"/></linearGradient>` +
  `<linearGradient id="l" x1="28" y1="0" x2="-110" y2="0" gradientUnits="userSpaceOnUse">` +
  `<stop offset="0" stop-color="${C.amber}" stop-opacity="0.45"/><stop offset="1" stop-color="${C.amber}" stop-opacity="0"/></linearGradient>` +
  `</defs><g transform="translate(${-RAYS.x} ${-RAYS.y})">` +
  `<path d="M28 -7.5L200 -26V10z" fill="url(#r)"/>` +
  `<path d="M28 -7.5L-110 -24V8z" fill="url(#l)"/>` +
  `</g></svg>`

/** Цвет тёмного фонаря (идёт загрузка). */
const LAMP_OFF = "#3a4a6e"
/** Источники знака — один раз на модуль: «А» тёмная, «А» горит, лучи. Показывать с `objectFit: "fill"`
 *  (без него headless рисует SVG в его `width`/`height` и вдвое меньше бокса). */
const SRC = {
  dark: SvgSource(towerXml(LAMP_OFF, false)),
  lit: SvgSource(towerXml(C.amber, true)),
  rays: SvgSource(raysXml()),
}

/** Полная SVG-разметка «А» с лучами — для иконки LeStore (`store/icon.svg`). */
export const signXml = { tower: towerXml, rays: raysXml }

export type SignOptions = {
  /** Кегль букв, px; «А» — в рост прописной. */
  size: number
  /** Фонарь горит (с лучами). Функция — реактивно: переход тёмный → горит проявляет лучи. */
  lit: boolean | (() => boolean)
  /** Вспышка: стал true — лучи вытягиваются через кадр от фонаря (касание «зажечь» на загрузке). */
  burst?: () => boolean
}

/** Знак МАЯК. `lit` = false — «А» с тёмным фонарём; true — фонарь горит, из него расходятся лучи. */
export const MayakSign = (o: SignOptions) => {
  const lit = typeof o.lit === "function" ? o.lit : () => o.lit as boolean
  const s = o.size
  // «А» в рост прописной Yanone: высота ног (0…72 ед.) ≈ 0.71 кегля
  const u = (s * 0.71) / 72
  const aw = A.w * u
  const ah = A.h * u
  const letter = (t: string) =>
    UIText(t).style({
      fontFamily: FONT, fontSize: s, fontWeight: W.medium, color: C.paper, letterSpacing: "0.08em",
      lineHeight: s, zIndex: 1,
    })
  const rays = UIImage(SRC.rays).style({ objectFit: "fill",
    position: "absolute", left: (RAYS.x - A.x) * u, top: (RAYS.y - A.y) * u,
    width: RAYS.w * u, height: RAYS.h * u, opacity: lit() ? 1 : 0,
    // опора масштаба — фонарь (28; -7.5) в координатах лучей
    transformOrigin: `${(((A.lampX - RAYS.x) / RAYS.w) * 100).toFixed(1)}% ${(((A.lampY - RAYS.y) / RAYS.h) * 100).toFixed(1)}%`,
  })
  let burst = false
  effect(() => {
    if (!o.burst?.() || burst) return
    burst = true
    void rays.animateTo({ opacity: 1, transform: ["scale(1, 1)", "scale(4, 1.6)"], duration: 700, easing: "outCubic" })
  })
  const dark = UIImage(SRC.dark).style({ objectFit: "fill", width: aw, height: ah, display: () => (lit() ? "none" : "flex") })
  const on = UIImage(SRC.lit).style({ objectFit: "fill", width: aw, height: ah, display: () => (lit() ? "flex" : "none") })
  // фонарь зажёгся — лучи проявляются (без бесконечной анимации)
  let was = lit()
  effect(() => {
    const now = lit()
    if (now === was) return
    was = now
    if (now) void rays.animateTo({ opacity: [0, 1], duration: 900, easing: "outCubic" })
    else rays.style({ opacity: 0 })
  })
  const a = UIBox(rays, dark, on).style({
    width: aw, height: ah, ml: s * 0.02, mr: s * 0.1,
    // низ ног «А» — на базовой линии букв
    mb: s * 0.22,
  })
  return UIRow(letter("М"), a, letter("ЯК")).style({ alignItems: "flex-end", alignSelf: "flex-start" })
}
