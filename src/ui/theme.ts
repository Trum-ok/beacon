// Тема «Лоция» — язык морской карты: тонкие линии, шкалы, подписи прописными вразрядку, янтарный свет
// лампы, без плашек-коробок. Все экраны берут цвета, шрифт и размеры отсюда (#131).
// Макет — страница дизайна «Облик Маяка»; единица там — 1 px на кадре 844×390.

/** Yanone Kaffeesatz (OFL) — единственный шрифт приложения, файлы в `assets/fonts/yanone-*.ttf`. */
export const FONT = font("../../assets/fonts/yanone-400.ttf")
font("../../assets/fonts/yanone-300.ttf")
font("../../assets/fonts/yanone-500.ttf")
font("../../assets/fonts/yanone-700.ttf")

// текст без своего fontFamily — тоже Yanone
theme({ fontFamily: FONT })

/** Палитра: крем по сказочно-синему, янтарь — свет лампы, оранжевый — только шлюпка и крушение. */
export const C = {
  /** основной текст и линии — крем бумаги карты */
  paper: "#eee4cb",
  /** приглушённый текст: подписи шкал, вторые строки */
  muted: "rgba(238,228,203,0.7)",
  /** тонкие линии: дуга, шкала, обводка кнопок */
  line: "rgba(238,228,203,0.7)",
  /** еле заметные линии: пунктир, деления */
  faint: "rgba(238,228,203,0.32)",
  /** акцент — янтарь лампы: след кораблика, завод рукояти, важные цифры */
  amber: "#f2b84b",
  /** янтарь на светлом (рассвет, бумага записок) */
  amberInk: "#9a4a14",
  /** шлюпка и сигнальная ракета крушения */
  flare: "#ff7a36",
  /** сказочно-синий: фон загрузки и вуали; с прозрачностью — подложка под текст */
  navy: "#0b1226",
  veil: "rgba(9,22,46,0.8)",
  /** бумага записок и чернила на ней */
  sheet: "#eee4cb",
  ink: "#2b2a3a",
} as const

/** Вес начертаний: 300 / 400 / 500 / 700 (других у файлов нет — на телефоне упадёт в системный шрифт). */
export const W = { light: 300, regular: 400, medium: 500, bold: 700 } as const

/** Разрядка подписей прописными: `TRACK.caps` — подписи шкал и кнопок, `TRACK.wide` — знак и заголовки. */
export const TRACK = { caps: "0.1em", wide: "0.16em", tight: "0.02em" } as const

/** Подпись «прописными вразрядку»: прописные — в строке, разрядка — в стиле (`TRACK`). */
export const caps = (s: string): string => s.toUpperCase()

/** Мягкая тень под текстом вместо плашки: у `UIText` тени нет, поэтому её даёт контейнер —
 *  прозрачный бокс с размытой тёмной тенью (`boxShadow` рисуется только снаружи бокса). */
export const SOFT_SHADOW = "0 0 18px 10px rgba(5,12,30,0.55)"

/** Тень текста «Лоции» без бокса: у `UIText` нет `textShadow`, `boxShadow` даёт «окно», а радиальный
 *  градиент desktop-хост рисует прямоугольником — поэтому под текстом лежат его тёмные копии со сдвигом
 *  на пиксель (вниз сильнее): мягкий контур, который держит текст на светлом небе и в луче. */
export const SHADE = "rgba(5,12,30,0.55)"
const SHADE_OFF: [number, number][] = [[-1, 1], [1, 1], [0, 2], [0, -1]]

/** Тёмные копии текста под ним (кладутся в тот же `position: "relative"` бокс до самого текста).
 *  В `style` — только оформление текста: отступы и раскладку держит бокс. */
export const shadeCopies = (text: string | (() => string), style: object): UIText[] =>
  SHADE_OFF.map(([x, y]) =>
    UIText(text).style({ ...style, color: SHADE, position: "absolute", left: x, right: -x, top: y, bottom: -y }),
  )

/** Текст с тенью: `box` — в раскладку (отступы, `display`, анимации — ему), `label` — сам текст (`.named`). */
export const Shaded = (text: string | (() => string), style: object, boxStyle: object = {}): { box: UIBox; label: UIText } => {
  const label = UIText(text).style({ ...style })
  return { box: UIBox(...shadeCopies(text, style), label).style({ ...boxStyle, position: "relative" }), label }
}

/** Размеры текста на кадре 844×390 (не мельче 14 — правило читаемости на телефоне). */
export const SIZE = { caption: 14, body: 16, label: 18, title: 22, card: 28, hero: 40, sign: 56 } as const

/** Готовые стили текста. */
export const TEXT = {
  /** подпись шкалы, «⚓ N», минуты до рассвета — прописными вразрядку */
  label: { fontFamily: FONT, fontSize: SIZE.label, fontWeight: W.medium, letterSpacing: TRACK.caps, color: C.paper },
  /** вторая строка, пояснение */
  caption: { fontFamily: FONT, fontSize: SIZE.caption, fontWeight: W.regular, letterSpacing: TRACK.tight, color: C.muted },
  /** обычный текст: записки, фразы */
  body: { fontFamily: FONT, fontSize: SIZE.body, fontWeight: W.regular, color: C.paper },
  /** заголовок карточки этапа, «Ночь ждёт», «Рассвет» */
  title: { fontFamily: FONT, fontSize: SIZE.card, fontWeight: W.medium, letterSpacing: TRACK.wide, color: C.paper },
} as const

/** Кнопка «в линию»: тонкая обводка, без заливки; `primary` — янтарная обводка и текст. */
export const outlineButton = (primary = false) => ({
  borderWidth: 1, borderColor: primary ? C.amber : C.line, borderRadius: 2,
  bgColor: "rgba(9,22,46,0.35)", px: 20, py: 10, alignItems: "center" as const, justifyContent: "center" as const,
})

/** Иконки — одним стилем, в линию: tabler через `assetIcon` (id — строковый литерал, поэтому список здесь). */
export const ICON = {
  pause: assetIcon("tabler:player-pause"),
  play: assetIcon("tabler:player-play"),
  newNight: assetIcon("tabler:refresh"),
  anchor: assetIcon("tabler:anchor"),
  moon: assetIcon("tabler:moon"),
  share: assetIcon("tabler:share"),
  sun: assetIcon("tabler:sun"),
  calm: assetIcon("tabler:moon-stars"),
  fog: assetIcon("tabler:mist"),
  rain: assetIcon("tabler:cloud-rain"),
  storm: assetIcon("tabler:cloud-storm"),
  dawn: assetIcon("tabler:sunset-2"),
  sound: assetIcon("tabler:volume"),
  phone: assetIcon("tabler:device-mobile"),
  /** «Крути» у рукояти — стрелка по часовой, как ход храповика */
  turn: assetIcon("tabler:rotate-clockwise"),
} as const
