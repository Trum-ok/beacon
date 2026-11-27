// Записки капитанов и журнал смотрителя — ОБЩИЙ модуль (не .server.ts): заготовки-фоллбэки и чистка
// ответа ИИ. Импортируют и сервер (`dawn.server.ts`), и клиент (`dawn.ts`): фоллбэк есть по обе стороны.
// Без SDK-глобалов и без состояния. Заготовки детерминированы по сиду: тот же итог — те же слова.
import type { Dawn, NightReport } from "../core/report"

type Ship = NightReport["ships"][number]

/** Записка — не длиннее (символов); журнал — не длиннее. Больше на 844×390 не читается. */
export const NOTE_MAX = 120
export const LOG_MAX = 260

const pick = <T>(list: readonly T[], n: number): T => list[Math.abs(Math.floor(n)) % list.length]

/** «разок», «дважды», «трижды», «4 раза» — сколько раз теряли луч. */
const times = (n: number): string =>
  n === 1 ? "Разок" : n === 2 ? "Дважды" : n === 3 ? "Трижды" : n < 5 ? `${n} раза` : `${n} раз`

/** Рыбак — простой и тёплый. `{rock}` — имя скалы в кавычках, без склонения. */
const FISHING = {
  clean: [
    "Шли на ваш свет, как по ниточке. Дома уже, уха на огне.",
    "Свет ваш видно было с самого мыса. Спасибо, что не дали заплутать.",
    "Ни разу вас из виду не потеряли. Жена велела кланяться смотрителю.",
  ],
  lost: [
    "{times} теряли ваш свет — и всякий раз вы нас находили. Спасибо.",
    "{times} уходили во тьму, а луч всё равно за нами возвращался. Благодарим.",
  ],
  rock: [
    "У камней «{rock}» прошли впритирку. Спасибо, что светили прямо на них.",
    "Камни «{rock}» были в двух вёслах от борта. Без вашего света не разглядели бы.",
  ],
  both: [
    "{times} теряли ваш свет, у камней «{rock}» чуть не царапнули борт — а всё ж дома. Спасибо, что вернулись за нами.",
    "{times} уходили в темноту, мимо «{rock}» — впритирку. Вы нас вытянули, смотритель.",
  ],
}

/** Грузовой капитан — сухой и вежливый. */
const CARGO = {
  clean: ["Проводка образцовая. Груз и команда в порядке. Благодарю маяк."],
  lost: ["{times} теряли ориентир, но курс восстановили по вашему лучу. Признателен."],
  rock: ["Прошли камни «{rock}» на малой дистанции. Ваш луч их вовремя показал. Благодарю."],
  both: ["{times} теряли ориентир, у камней «{rock}» — малая дистанция. Груз цел. Признателен маяку."],
}

/** Записка одного спасённого корабля. `n` — номер варианта (сид + порядок). */
export const fallbackNote = (s: Ship, n: number): string => {
  const voice = s.kind === "cargo" ? CARGO : FISHING
  const rock = s.nearMiss?.trim()
  const list = s.lostTimes > 0 && rock ? voice.both : s.lostTimes > 0 ? voice.lost : rock ? voice.rock : voice.clean
  return pick(list, n).replace("{times}", times(s.lostTimes)).replace("{rock}", rock ?? "")
}

const LOGS = {
  empty: [
    "Ночь прошла тихо: фонарь горел до утра, залив спал. Ни одного паруса — и то хорошо.",
  ],
  all: [
    "Все до одного дома: {names}. Фонарь можно гасить, чайник — ставить.",
    "Ночь была долгая, но к утру в гавани все: {names}. Хорошая вахта.",
  ],
  some: [
    "В гавани {names}. {rest} Утро всех соберёт.",
    "Дома {names}. {rest} Фонарь отдохнёт до вечера.",
  ],
  none: [
    "Этой ночью шторм был сильнее фонаря. {rest} Все целы — а это главное.",
  ],
}

const list = (names: string[]): string =>
  names.length <= 1 ? names.join("") : names.slice(0, -1).join(", ") + " и " + names[names.length - 1]

/** Журнал смотрителя по итогу ночи. */
export const fallbackLog = (r: NightReport): string => {
  const docked = r.ships.filter((s) => s.outcome === "docked").map((s) => `«${s.name}»`)
  const wrecked = r.ships.filter((s) => s.outcome === "wrecked").length
  const waited = r.ships.filter((s) => s.outcome === "waited").length
  const rest = [
    wrecked > 0 ? (wrecked === 1 ? "Одна команда ушла с камней на шлюпке." : "Команды с камней ушли на шлюпках.") : "",
    waited > 0 ? (waited === 1 ? "Один корабль пережидает в бухте." : "Кто-то пережидает в бухте.") : "",
  ].filter(Boolean).join(" ")
  const text = r.ships.length === 0
    ? pick(LOGS.empty, r.seed)
    : docked.length === r.ships.length
      ? pick(LOGS.all, r.seed)
      : docked.length > 0
        ? pick(LOGS.some, r.seed)
        : pick(LOGS.none, r.seed)
  return text.replace("{names}", list(docked)).replace("{rest}", rest).replace(/\s+/g, " ").trim()
}

/** Заготовка целиком: записка каждому спасённому + журнал. */
export const fallbackDawn = (r: NightReport): Dawn => ({
  notes: r.ships
    .filter((s) => s.outcome === "docked")
    .map((s, i) => ({ ship: s.name, text: fallbackNote(s, r.seed + i) })),
  log: fallbackLog(r),
})

/** Одна строка без переносов, кавычек-ёлочек по краям и не длиннее `max` (по слову, с «…»). */
export const cleanLine = (text: string, max: number): string => {
  const t = String(text ?? "").replace(/\s+/g, " ").trim().replace(/^[«"“]+|[»"”]+$/g, "").trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(" ")
  return (sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[,.;:—–\s-]+$/, "") + "…"
}

/**
 * Ответ ИИ → то, что можно показать: записки только спасённых (по имени из `report`, порядок — порядок
 * флота, одна на корабль), каждому спасённому без записки — заготовка; пустой журнал — заготовка.
 * `null` — от ИИ не пришло ничего годного (ни одной записки и пустой журнал).
 */
export const cleanDawn = (d: Dawn, r: NightReport): Dawn | null => {
  const fb = fallbackDawn(r)
  const byShip = new Map<string, string>()
  for (const n of d?.notes ?? []) {
    const ship = cleanLine(n?.ship ?? "", 60).toLowerCase()
    const text = cleanLine(n?.text ?? "", NOTE_MAX)
    if (ship && text && !byShip.has(ship)) byShip.set(ship, text)
  }
  const log = cleanLine(d?.log ?? "", LOG_MAX)
  let fromAi = 0
  const notes = fb.notes.map((f) => {
    const t = byShip.get(f.ship.toLowerCase())
    if (t) fromAi++
    return { ship: f.ship, text: t ?? f.text }
  })
  if (fromAi === 0 && !log) return null
  return { notes, log: log || fb.log }
}
