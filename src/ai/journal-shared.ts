// Запись в журнал за сессию: типы, заготовки и чистка ответа модели. ОБЩИЙ модуль — его читают и
// сервер (`journal.server.ts`), и приложение (`journal.ts`), поэтому фоллбэк есть по обе стороны.
// Без signal'ов и SDK-объектов: только данные и строки.
import { biomeNames } from "../core/biomes"
import { cleanLine, taskForThought } from "./camp"

/** Ответ модели (DESIGN.md → «Роль ИИ»): заголовок и 2–4 предложения. */
export type JournalEntry = { title: string; text: string }

/** Что знает герой в лагере. `biomes` — id по порядку ("beach" | "jungle" | "meadow"). */
export type JournalContext = { km: number; biomes: string[]; task: string }

/** Длины на карточке итога. */
export const JOURNAL_TITLE_MAX = 40
export const JOURNAL_TEXT_MAX = 320

/** Короче этого (км) — «почти не шли»: «прошли 0 м» звучит как упрёк. */
const SHORT_KM = 0.02

/** Как биом звучит в «прошли … по пляжу». */
const ALONG: Record<string, string> = { beach: "по пляжу", jungle: "через джунгли", meadow: "по лугам" }

/** «по пляжу», «по пляжу и через джунгли», «по пляжу, через джунгли и по лугам». */
export const alongWords = (biomes: string[]): string => {
  const parts = biomes.filter((b, i) => ALONG[b] && biomes.indexOf(b) === i).map((b) => ALONG[b])
  if (parts.length === 0) return "по тропе"
  if (parts.length === 1) return parts[0]
  return parts.slice(0, -1).join(", ") + " и " + parts[parts.length - 1]
}

/** Путь словами, как на экране: «350 м», «1,24 км», «12,4 км». */
export const distanceWords = (km: number): string => {
  const k = Math.max(0, km)
  if (k < 1) return `${Math.round(k * 1000)} м`
  return k.toFixed(k < 10 ? 2 : k < 100 ? 1 : 0).replace(".", ",") + " км"
}

/**
 * Заготовки — герой никогда не ждёт ИИ. Голос: тёплый, немногословный, лёгкий юмор; про дорогу,
 * лагерь, отдых. Без лозунгов, советов и оценок, как прошёл день. Подстановки: `{dist}` — «1,24 км»,
 * `{along}` — «по пляжу», `{task}` — задача в «…» (не склоняется — фраза верна для любой).
 */
export const FALLBACK_JOURNAL: JournalEntry[] = [
  { title: "Лагерь на ночь", text: "Сегодня прошли {dist} {along}. Шли без спешки, как договаривались. Костёр трещит, тропа подождёт до завтра." },
  { title: "Тихий вечер", text: "{Dist} {along} — столько вышло сегодня. Ботинки сохнут у огня. Хороший был день, неторопливый." },
  { title: "Там, где остановились", text: "Встали прямо здесь, после {dist} {along}. Место не хуже других, а костёр даже лучше. Завтра пойдём отсюда." },
  { title: "Запись у костра", text: "Прошли {dist} {along}. Видели облака, слышали ветер. Рюкзак снят, чай почти готов." },
]

/** С задачей человека: упоминается мимоходом и по-доброму, без оценки, как она идёт. */
export const TASK_JOURNAL: JournalEntry[] = [
  { title: "Лагерь на ночь", text: "Сегодня прошли {dist} {along}. У тебя было «{task}», у меня — тропа. Костёр горит, ботинки сохнут." },
  { title: "Два дела за день", text: "Ты — над «{task}», я — {dist} {along}. Так и шли рядом. Теперь можно посидеть у огня." },
  { title: "Запись у костра", text: "{Dist} {along}. Всю дорогу помнил про твоё «{task}». Записал его сюда, рядом с костром." },
]

/** Почти не шли: тоже день, без упрёка. */
export const SHORT_JOURNAL: JournalEntry[] = [
  { title: "Короткий привал", text: "Сегодня почти не шли — и ладно. Посидели у огня, послушали ветер. Тропа никуда не денется." },
  { title: "Лагерь у порога", text: "Далеко не ушли, зато костёр развели. Иногда день — это просто посидеть рядом." },
]

const fill = (s: string, dist: string, along: string, task: string): string =>
  s.replace("{Dist}", dist.charAt(0).toUpperCase() + dist.slice(1))
    .replace("{dist}", dist)
    .replace("{along}", along)
    .replace("{task}", task)

/** Заготовка №n для этой сессии. Детерминированно — тест и повтор дают одно и то же. */
export const fallbackJournal = (ctx: JournalContext, n = 0): JournalEntry => {
  const i = Math.abs(Math.floor(n))
  const t = taskForThought(ctx.task)
  const list = ctx.km < SHORT_KM ? SHORT_JOURNAL : t ? TASK_JOURNAL : FALLBACK_JOURNAL
  const tpl = list[i % list.length]
  const dist = distanceWords(ctx.km)
  const along = alongWords(ctx.biomes)
  return { title: fill(tpl.title, dist, along, t), text: fill(tpl.text, dist, along, t) }
}

/** Контекст словами для модели. Задача — данные человека: в одну строку и коротко. */
export const describeJournal = (ctx: JournalContext): string => {
  const names = biomeNames(ctx.biomes)
  const where = names.length > 0 ? names.join(", ") : "тропа"
  const t = cleanLine(ctx.task, 120)
  return [
    ctx.km < SHORT_KM ? "За сессию почти не прошли." : `Пройдено за сессию: ${distanceWords(ctx.km)}.`,
    `Места по пути: ${where}.`,
    t ? `Человек всё это время работал над: ${t}` : "Над чем работал человек, он не сказал.",
  ].join("\n")
}

/** Текст: без переносов и лишних пробелов, не длиннее `JOURNAL_TEXT_MAX` — по концу предложения. */
const cleanText = (s: string): string => {
  const t = s.replace(/\s+/g, " ").trim()
  if (t.length <= JOURNAL_TEXT_MAX) return t
  const cut = t.slice(0, JOURNAL_TEXT_MAX)
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("… "), cut.lastIndexOf("! "))
  return end > JOURNAL_TEXT_MAX / 3 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "…"
}

/** Ответ модели → чистая запись; пустой заголовок или текст — null (вызывающий берёт заготовку). */
export const cleanJournal = (e: JournalEntry): JournalEntry | null => {
  const title = cleanLine(e.title, JOURNAL_TITLE_MAX).replace(/[.!]+$/, "")
  const text = cleanText(e.text)
  return title && text ? { title, text } : null
}
