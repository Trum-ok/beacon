// Записки капитанов и журнал смотрителя — ОБЩИЙ модуль (не .server.ts): заготовки-фоллбэки и чистка
// ответа ИИ. Импортируют и сервер (`dawn.server.ts`), и клиент (`dawn.ts`): фоллбэк есть по обе стороны.
// Без SDK-глобалов и без состояния. Заготовки детерминированы по сиду: тот же итог — те же слова.
// Внутри одной ночи вариант не повторяется: каждая группа (голос × случай) тасуется по сиду и выдаётся
// без возврата; повтор — только когда спасённых одного случая больше, чем вариантов в группе.
import type { Dawn, NightReport } from "../core/report"

type Ship = NightReport["ships"][number]

/** Записка — не длиннее (символов); журнал — не длиннее. Больше на 844×390 не читается. */
export const NOTE_MAX = 120
export const LOG_MAX = 260

/** Детерминированный ГПСЧ (mulberry32) — одинаков на клиенте и сервере. */
const rng = (seed: number): (() => number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Строка → число (соль группы, чтобы группы тасовались по-разному). */
const hash = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Порядок вариантов группы `key` в ночи `seed`: перестановка 0..len-1. */
const order = (len: number, seed: number, key: string): number[] => {
  const r = rng((Math.floor(seed) ^ hash(key)) >>> 0)
  const idx = Array.from({ length: len }, (_, i) => i)
  for (let i = len - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    const t = idx[i]
    idx[i] = idx[j]
    idx[j] = t
  }
  return idx
}

/** «Разок», «Дважды», «Трижды», «4 раза» — сколько раз теряли луч (в начале фразы). */
const times = (n: number): string =>
  n === 1 ? "Разок" : n === 2 ? "Дважды" : n === 3 ? "Трижды" : n < 5 ? `${n} раза` : `${n} раз`

type Voice = { clean: string[]; lost: string[]; rock: string[]; both: string[] }
type Case = keyof Voice

/** Рыбак — простой и тёплый. `{times}` — в начале фразы; `{rock}` — имя скалы, без склонения. */
const FISHING: Voice = {
  clean: [
    "Шли на ваш свет, как по ниточке. Дома уже, уха на огне.",
    "Свет ваш видно было с самого мыса. Спасибо, что не дали заплутать.",
    "Ни разу вас из виду не потеряли. Жена велела кланяться смотрителю.",
    "Луч ваш нас прямо до причала довёл. Завтра занесём вам свежей рыбки.",
    "Сынишка всю ночь глядел на ваш фонарь и не боялся. Спасибо, смотритель.",
    "Шли спокойно, будто по своей улице. Хороший у вас фонарь, тёплый.",
    "Как увидели луч — так и выдохнули. Дома, сухие, чай пьём.",
    "Ваш свет нам всю дорогу подмигивал. Причалили, сети сушим.",
  ],
  lost: [
    "{times} теряли ваш свет — и всякий раз вы нас находили. Спасибо.",
    "{times} уходили во тьму, а луч всё равно за нами возвращался. Благодарим.",
    "{times} сбивались с курса, но фонарь ваш нас терпеливо ждал. Дома мы.",
    "{times} думали — всё, заплутали. А луч опять тут как тут. Спасибо вам.",
    "{times} пропадал ваш свет за дождём, и каждый раз выручал. Кланяемся.",
    "{times} нас сносило в темноту. Вы не бросили — вот и дома. Спасибо.",
    "{times} теряли маяк из виду. Старпом ворчал, а вы всё одно нашли нас.",
    "{times} крутились впотьмах, пока луч не подхватил. Добрая у вас вахта.",
  ],
  rock: [
    "У камней «{rock}» прошли впритирку. Спасибо, что светили прямо на них.",
    "Камни «{rock}» были в двух вёслах от борта. Без вашего света не разглядели бы.",
    "Возле камней «{rock}» сердце в пятки ушло, да луч вовремя показал. Дома, спасибо.",
    "Камни «{rock}» чуть не поцеловали бортом. Вы подсветили — мы отвернули.",
    "У камней «{rock}» шли на цыпочках, по вашему лучу. Обошлось, благодарим.",
    "Камни «{rock}» в тумане и не видать, а вы показали. Спасибо, смотритель.",
    "Мимо камней «{rock}» проскочили, как мышка мимо кота. Ваш свет выручил.",
    "У камней «{rock}» бы и остались, кабы не ваш фонарь. Кланяемся всей лодкой.",
  ],
  both: [
    "{times} теряли ваш свет, у камней «{rock}» едва не царапнули борт — а всё ж дома. Спасибо.",
    "{times} уходили в темноту, мимо камней «{rock}» — впритирку. Вы нас вытянули, смотритель.",
    "{times} сбивались, а у камней «{rock}» чуть не сели. Луч вернулся — и мы дома.",
    "{times} теряли маяк, «{rock}» прошли на волосок. Жена уже пирог печёт — для вас.",
    "{times} блуждали впотьмах, у камней «{rock}» дух захватило. Вы не бросили — спасибо.",
    "{times} пропадал ваш свет, а «{rock}» выросли прямо перед носом. Обошлось вашими стараниями.",
    "{times} нас сносило, «{rock}» видели совсем близко. Дома теперь, греемся.",
    "{times} теряли луч, мимо камней «{rock}» шли на цыпочках. Добрая у вас вахта, смотритель.",
  ],
}

/** Грузовой капитан — сухой и вежливый. */
const CARGO: Voice = {
  clean: [
    "Проводка образцовая. Груз и команда в порядке. Благодарю маяк.",
    "Шли по вашему лучу без отклонений. Швартовка штатная. Признателен.",
    "Ориентир держали всю ночь. Груз сухой, команда отдыхает. Спасибо.",
    "Видимость маяка отличная. Пришли по графику. Благодарю смотрителя.",
    "Курс по лучу — без замечаний. В судовой журнал занёс благодарность маяку.",
    "Вахта прошла спокойно, ваш свет — тому причина. С уважением, капитан.",
  ],
  lost: [
    "{times} теряли ориентир, но курс восстановили по вашему лучу. Признателен.",
    "{times} теряли маяк из виду. Луч возвращался исправно. Груз цел, благодарю.",
    "{times} выходили из луча, каждый раз находили курс. Работа маяка — отличная.",
    "{times} сносило течением, но вы держали нас на свету. Признателен.",
    "{times} теряли видимость маяка. Пришли с опозданием, но в порядке. Спасибо.",
    "{times} сбивались с курса. Ваш луч исправлял. Отмечу в рапорте.",
  ],
  rock: [
    "Прошли камни «{rock}» на малой дистанции. Ваш луч их вовремя показал. Благодарю.",
    "У камней «{rock}» — опасное сближение, вовремя предотвращено вашим светом. Признателен.",
    "Камни «{rock}» обошли благодаря подсветке. Груз цел. С уважением.",
    "«{rock}» были на траверзе ближе нормы. Ваш луч сработал безупречно.",
    "Возле камней «{rock}» пришлось маневрировать. Без маяка не справились бы. Благодарю.",
    "Отмечу в рапорте: у камней «{rock}» нас выручил маяк. Признателен смотрителю.",
  ],
  both: [
    "{times} теряли ориентир, у камней «{rock}» — малая дистанция. Груз цел. Признателен маяку.",
    "{times} выходили из луча, у камней «{rock}» — опасное сближение. Пришли. Благодарю.",
    "{times} теряли маяк, «{rock}» прошли ближе нормы. Команда в порядке. Спасибо.",
    "{times} сбивались с курса, у камней «{rock}» маневрировали. Ваш луч выручил. Признателен.",
    "{times} теряли видимость, «{rock}» — на малой дистанции. Всё штатно благодаря вам.",
    "{times} сносило, у камней «{rock}» было тесно. Груз и люди целы. Благодарю смотрителя.",
  ],
}

const caseOf = (s: Ship): Case => {
  const rock = s.nearMiss?.trim()
  return s.lostTimes > 0 && rock ? "both" : s.lostTimes > 0 ? "lost" : rock ? "rock" : "clean"
}

const groupOf = (s: Ship): { key: string; list: string[] } => {
  const voice = s.kind === "cargo" ? "cargo" : "fishing"
  const c = caseOf(s)
  return { key: `${voice}.${c}`, list: (voice === "cargo" ? CARGO : FISHING)[c] }
}

const render = (s: Ship, template: string): string =>
  cleanLine(template.replace("{times}", times(s.lostTimes)).replace("{rock}", s.nearMiss?.trim() ?? ""), NOTE_MAX)

/** Записка одного спасённого корабля. `n` — номер варианта в его группе (по модулю). */
export const fallbackNote = (s: Ship, n: number): string => {
  const { list } = groupOf(s)
  return render(s, list[Math.abs(Math.floor(n)) % list.length])
}

/** Все варианты записки корабля в порядке ночи `seed`, начиная с `k`-го по выдаче в его группе. */
const variants = (s: Ship, seed: number, k: number): string[] => {
  const { key, list } = groupOf(s)
  const ord = order(list.length, seed, key)
  return ord.map((_, i) => render(s, list[ord[(k + i) % ord.length]]))
}

const LOGS = {
  empty: [
    "Ночь прошла тихо: фонарь горел до утра, залив спал. Ни одного паруса — и то хорошо.",
    "Залив всю ночь был пустой. Фонарь светил для чаек и для звёзд. Утро ясное.",
    "Ни одного корабля за ночь. Протёр линзу, завёл рукоять, послушал море.",
    "Тихая вахта: ни паруса, ни огонька. Значит, все сидят по домам — и славно.",
  ],
  all: [
    "Все до одного дома: {names}. Фонарь можно гасить, чайник — ставить.",
    "Ночь была долгая, но к утру в гавани все: {names}. Хорошая вахта.",
    "Привёл всех: {names}. Колокол звонил не зря. Теперь можно и вздремнуть.",
    "Гавань полна: {names}. Шторм ушёл, а огни на причале ещё горят.",
    "К рассвету у причала все: {names}. Залив спокоен, фонарь своё отработал.",
  ],
  some: [
    "В гавани {names}. {rest} Утро всех соберёт.",
    "Дома {names}. {rest} Фонарь отдохнёт до вечера.",
    "К утру пришли {names}. {rest} Все живы — а это главное.",
    "У причала {names}. {rest} Ночь была неспокойная, да обошлось.",
    "Довёл {names}. {rest} Завтра ночью снова зажгу фонарь.",
  ],
  none: [
    "Этой ночью шторм был сильнее фонаря. {rest} Все целы — а это главное.",
    "До гавани никто не дошёл. {rest} Люди целы, лодки починят.",
    "Тяжёлая ночь, залив не отпустил. {rest} Зато все живы и обогреты.",
    "Шторм спутал все курсы. {rest} Следующей ночью посвечу внимательней.",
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
  const key: keyof typeof LOGS =
    r.ships.length === 0 ? "empty" : docked.length === r.ships.length ? "all" : docked.length > 0 ? "some" : "none"
  const text = LOGS[key][order(LOGS[key].length, r.seed, `log.${key}`)[0]]
  return cleanLine(text.replace("{names}", list(docked)).replace("{rest}", rest), LOG_MAX)
}

/** Записки спасённых по порядку флота: каждый следующий в группе берёт следующий вариант ночи. */
const fallbackNotes = (r: NightReport): { ship: string; options: string[] }[] => {
  const taken = new Map<string, number>()
  return r.ships
    .filter((s) => s.outcome === "docked")
    .map((s) => {
      const { key } = groupOf(s)
      const k = taken.get(key) ?? 0
      taken.set(key, k + 1)
      return { ship: s.name, options: variants(s, r.seed, k) }
    })
}

/** Заготовка целиком: записка каждому спасённому (без повторов в ночи) + журнал. */
export const fallbackDawn = (r: NightReport): Dawn => ({
  notes: fallbackNotes(r).map((n) => ({ ship: n.ship, text: n.options[0] })),
  log: fallbackLog(r),
})

/** Одна строка без переносов, кавычек-ёлочек по краям и не длиннее `max` (по слову, с «…»). */
export const cleanLine = (text: string, max: number): string => {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim()
  // кавычки по краям снимаем, только если ими обёрнута вся строка («{rock}» в начале — не обёртка)
  const t = /^[«"“][^«»"“”]*[»"”]$/.test(raw) ? raw.slice(1, -1).trim() : raw
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(" ")
  return (sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[,.;:—–\s-]+$/, "") + "…"
}

/** Слова записки (≥ 3 букв) без имён кораблей и скал — для сравнения «почти одинаковых». */
const words = (text: string, names: string[]): Set<string> => {
  let t = text.toLowerCase().replace(/ё/g, "е")
  for (const n of names) if (n.trim()) t = t.split(n.toLowerCase().replace(/ё/g, "е")).join(" ")
  return new Set(t.split(/[^a-zа-я0-9]+/).filter((w) => w.length >= 3))
}

/** Почти одинаковые записки: доля общих слов от меньшей ≥ `SIMILAR`. */
export const SIMILAR = 0.6
const similar = (a: Set<string>, b: Set<string>): boolean => {
  const small = Math.min(a.size, b.size)
  if (small === 0) return true
  let common = 0
  for (const w of a) if (b.has(w)) common++
  return common / small >= SIMILAR
}

/**
 * Ответ ИИ → то, что можно показать: записки только спасённых (по имени из `report`, порядок — порядок
 * флота, одна на корабль), каждому спасённому без записки — заготовка; записка, почти повторяющая уже
 * взятую (`SIMILAR`), тоже заменяется — первой непохожей заготовкой; пустой журнал — заготовка.
 * `null` — от ИИ не пришло ничего годного (ни одной записки и пустой журнал).
 */
export const cleanDawn = (d: Dawn, r: NightReport): Dawn | null => {
  const byShip = new Map<string, string>()
  for (const n of d?.notes ?? []) {
    const ship = cleanLine(n?.ship ?? "", 60).toLowerCase()
    const text = cleanLine(n?.text ?? "", NOTE_MAX)
    if (ship && text && !byShip.has(ship)) byShip.set(ship, text)
  }
  const log = cleanLine(d?.log ?? "", LOG_MAX)
  const names = r.ships.flatMap((s) => [s.name, s.nearMiss ?? ""])
  const kept: Set<string>[] = []
  let fromAi = 0
  const notes = fallbackNotes(r).map((f) => {
    const ai = byShip.get(f.ship.toLowerCase())
    const candidates = ai ? [ai, ...f.options] : f.options
    const text = candidates.find((t) => !kept.some((k) => similar(k, words(t, names)))) ?? f.options[0]
    if (ai !== undefined && text === ai) fromAi++
    kept.push(words(text, names))
    return { ship: f.ship, text }
  })
  if (fromAi === 0 && !log) return null
  return { notes, log: log || fallbackLog(r) }
}
