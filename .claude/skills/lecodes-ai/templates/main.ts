// main.ts — клиент. Герой НЕ ждёт ИИ: сразу играет по заготовке, ответ сервера подменяет её, если успел.
import { fallbackPlan, fallbackThought, type Sourced } from "./story"
import { campThought, planLeg } from "./story.server"

const AI_TIMEOUT_MS = 8000                        // дольше не ждём: дальше — заготовка, поздний ответ выбрасываем
const thinking = signal(0)                        // сколько запросов в полёте → индикатор «тропа думает…»

/** Вызов эндпоинта с ИИ, который НИКОГДА не бросает и не висит: при любой беде — `fallback`. */
const askAi = async <T>(what: string, call: () => Promise<Sourced<T>>, fallback: T): Promise<T> => {
  thinking.value++
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((done) => { timer = setTimeout(() => done(null), AI_TIMEOUT_MS) })
  try {
    const r = await Promise.race([call(), timeout])
    if (!r) { console.log(`[ai] ${what} client-fallback: timeout`); return fallback }
    console.log(`[ai] ${what} source=${r.source}${r.reason ? " reason=" + r.reason : ""}`)
    return r.data
  } catch (e) {
    // сервер сам отдаёт заготовку на AiError; сюда попадает offline (status 0), 500 (invalid/баг), 429 транспорта
    const why = e instanceof RpcError ? `${e.status}${e.ai ? " " + e.ai : ""}` : String(e)
    console.log(`[ai] ${what} client-fallback: ${why}`)
    return fallback
  } finally {
    clearTimeout(timer)
    thinking.value--
  }
}

const seed = 7                                    // в игре — номер сессии
const plan = signal(fallbackPlan(seed))           // заготовка сразу: играть можно с первого кадра
const scene = signal(0)
const thought = signal<string[]>([])

UIScreen(
  UIText(() => `${plan.value.mood} · ${plan.value.weather}`).named("mood"),
  UIText(() => plan.value.scenes[Math.min(scene.value, plan.value.scenes.length - 1)].line).named("scene"),
  UIText(() => thought.value.join(" ")).named("thought"),
  UIText(() => (thinking.value > 0 ? "тропа думает…" : "")).named("thinking"),
  UIButton(UIText("Дальше")).named("next").onClick(() => { scene.value++ }),
  UIButton(UIText("Привал")).named("camp").onClick(async () => {
    thought.value = fallbackThought(scene.value).lines        // сразу заготовка — герою есть что сказать
    thought.value = (await askAi("camp", () => campThought(scene.value, plan.peek().mood), { lines: thought.peek() })).lines
  }),
).style({ gap: 12, padding: 24 }).named("trail").open()

// Старт сессии: план просим в фоне; подменяем, только если герой ещё не ушёл с первой сцены.
askAi("plan", () => planLeg(seed, ""), plan.peek()).then((p) => { if (scene.peek() === 0) plan.value = p })
