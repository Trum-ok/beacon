---
name: lecodes-ai
description: Бэкенд LeCodes (*.server.ts) и ИИ: эндпоинты, ai.send<T>, ai.decide, AiError и фоллбэки, лимиты, секреты env, хранение (stored signals, localStorage, db, db.auth), login/link/push/publish и проверка настоящего ИИ на le.codes, тесты бэкенда (`call`, fixtures, `lecodes call`). Грузить перед серверным кодом, LLM или выкладкой.
---

# LeCodes: бэкенд и ИИ (`*.server.ts`, `ai.send<T>`)

Базовые правила SDK, окружение и verify — skill `lecodes`. Формат flow-тестов — skill
`lecodes-flow-tests` (здесь только то, что специфично для бэкенда/ИИ). Первоисточник —
`.claude/skills/lecodes/docs/api/runtime/ai.md` (1000+ строк: чаты, tools, web, картинки — туда же;
раздел Pitfalls), `server-functions.md`, `keys.md`, `database.md`, `sign-in.md`; сигнатуры —
`.lecodes/types/types/server/{ai,errors}.d.ts`, `types/runtime/{rpc,resource}.d.ts`.
Рядом: `templates/` (проверенный шаблон), `reference/deploy.md` (выкладка, настоящий ИИ),
`reference/server-and-storage.md` (эндпоинты, вызов из приложения, хранение, вход, push).

## 1. Как устроен вызов

```
main.ts ──import { planLeg } from "./story.server"──▶ story.server.ts: export async function planLeg()
                (RPC, аргументы проверяются по TS-типам)            └─▶ await ai.send<LegPlan>({ system, text, maxTokens })
```

- `ai.send` / `ai.decide` / чаты — **только в `*.server.ts`** (в приложении — ошибка компиляции).
  Ключ и модель в коде не указываются: модель — настройка проекта (Data → AI; Free = Haiku),
  платит владелец проекта кредитами. `ai.send({ model })` → `invalid`.
- Эндпоинт = `export async function` в `*.server.ts` (не async → ошибка компиляции; `export default`
  нельзя). Аргументы — JSON, проверяются по типам параметров (неверный → 400). Ожидание модели не
  входит в лимит эндпоинта 30 с. Стриминга у `ai.send` нет (живой текст — только чат, см. ai.md).
- `ai.send<T>(req)` → `{ data: T, stop: "end", usage }`. Компилятор вшивает JSON-схему `T` в вызов,
  ответ модели проверяется по ней: `data` всегда целый `T`, иначе `AiError("incomplete")`.
- Классификация (да/нет, категория, оценка) — не `send<T>`, а `ai.decide` + `ai.yesNo/choice/score`:
  ~1 с и в разы дешевле (ai.md#decide).

**Правила для `T`** — `ai.md#typed` (что можно/нельзя, имена полей = инструкция, диапазонов нет →
чистить на сервере). Сверх доков (проверено):
- плохой `T` ловят только `lecodes compile`/`lecodes test` (exit 1), **НЕ `tsc`**;
- `(typeof CATALOG)[number]` от `as const`-массива и типы, импортированные из общего файла, работают;
- не только алиас (`const s = ai.send`), но и дженерик-обёртка `askTyped<T>()` ломает вшивание схемы →
  нет `data` / ошибка компиляции. Обёртывать можно только catch (как `fallbackOrThrow` в шаблоне);
- typed `send<T>` не берёт `ai.webSearch/webFetch` (`invalid`): сначала обычный send с поиском,
  потом typed с его текстом.

## 2. Шаблон (проверен 2026-11-24, lecodes-cli 2.14.3): `templates/`

| файл | что |
|---|---|
| `story.ts` | ОБЩИЙ модуль: каталоги `as const`, типы `LegPlan`/`CampThought`/`JournalEntry`, `Sourced<T>`, заготовки по seed |
| `story.server.ts` | три эндпоинта с `ai.send<T>`; `cleanPlan` режет до каталогов/длин; `fallbackOrThrow`: `AiError` → заготовка + `reason`, `invalid` → бросить (наш баг, 500) |
| `main.ts` | `askAi(what, call, fallback)` — никогда не бросает и не висит (таймаут 8 с); счётчик `thinking` → «тропа думает…»; заготовка показана сразу, ответ ИИ подменяет её, только если ещё не поздно |
| `tests/*.flow.json` | фоллбэк в UI + offline; серверный тест через `call`; «успешный» ответ ИИ и `busy` через fixtures |

Двойной фоллбэк обязателен: сервер закрывает `AiError`, клиент — offline (status 0), 500, 429
транспорта, таймаут. Заготовки — в общем файле, чтобы их видели обе стороны.

Перенос в проект: скопировать 3 файла + тесты, переименовать типы/каталоги/тексты, `scene`-логику
заменить своей. `tsc` + `lecodes test` → зелёные.

## 3. Ошибки и лимиты → что делать

Причины, HTTP-статусы и все лимиты — `ai.md#errors`, `ai.md#limits`. В приложении код —
`RpcError.ai` / `Failure.ai`.

Реакция на `AiError.code` — всегда заготовка, плюс: `busy` — не ретраить в цикле; `credits` — до
конца сессии; `budget` — до завтра (UTC); `incomplete` — поднять `maxTokens`, упростить `T`;
`invalid` — наш баг: чинить код (текст в логе сервера); `limit` — только у чатов.

- Дешевле и надёжнее: единицы вызовов за сессию (у «Маяка» — один, на рассвете), короткий `maxTokens`,
  никогда не звать ИИ из цикла кадра и из серверного `computed` (каждый перезапуск — платный запрос).
- **На демо много телефонов разом → `busy`** (8 одновременных запросов на проект; с устройства — 1 в 5 с,
  burst 5): заготовки должны быть не хуже ИИ.

## 4. Тестирование

**Локально ИИ не отвечает никогда** — `lecodes dev` (и с QR на телефоне), `test`, `call`, `render` →
`unavailable` (`[server:warn] ai.send works on a deployed backend only`); в desktop-сборках ИИ нет
вовсе. Демо ИИ — только с превью / опубликованной ссылки (матрица — `reference/deploy.md`). Локально
проверяются только фоллбэки и UI вокруг ответа. Все четыре способа проверены:

1. **Терминал**: `lecodes call story.server.ts#planLeg 7 '""'` → JSON с `"source": "fallback",
   "reason": "unavailable"` и `[server:log]` строками. Идёт в бэкенд запущенного `lecodes dev`, иначе в
   тестовый (`.lecodes/test-db`). Неверный тип аргумента → `400 seed: expected number, got string`.
2. **Серверный flow** (`templates/tests/ai-server.flow.json`): только шаги `call` → приложение не
   запускается. В кейсе без `clients` у `call` обязателен `"as": "<имя>"` (иначе «a call in a case
   with no client names its caller»). `expect.result` сравнивает только названные ключи (вложенные тоже).
3. **UI-flow** (`ai-fallback.flow.json`): клиент логирует `[ai] plan source=fallback reason=unavailable`
   → `expect.log`; `{ "client": "hero", "offline": true }` → проверка клиентского фоллбэка
   (`client-fallback: 0`). Нужен `"clients"` в конверте, иначе `offline` некому применить.
4. **Ответ ИИ без ИИ** (`ai-canned.*`): fixtures подменяют вызов эндпоинта — успешный
   `{ "json": { "ok": true, "result": {…} } }` и ошибка ИИ **плоским** конвертом
   `{ "json": { "ok": false, "status": 429, "message": "…", "ai": "busy" } }` (с вложенным
   `"error": {…}` код `ai` теряется — проверено). Так тестируется путь «ИИ ответил» и любой `AiError`.

**Настоящий ИИ** — после выкладки на le.codes (логин делает пользователь сам в браузере, агент не
логинится). **В «Маяке» проект уже привязан** (`lr52rs10`): `push` / `publish` — только из
`/Users/trum/code/misk/larp-publish` (`CLAUDE.md`, «Параллельные сессии»), `link` не запускать; проверка —
`le.codes/qr/lr52rs10`, в консоли `[ai] dawn source=ai`. Общий рецепт для нового проекта: `lecodes login` →
`lecodes link --push -m …` → превью в редакторе le.codes или
`lecodes publish` → открыть ссылку/QR и смотреть `[ai] … source=ai` в консоли. Подробно —
`reference/deploy.md`.

## 5. Хранение (кратко; подробнее `reference/server-and-storage.md`)

- **MVP / одно устройство**: `signal(x).stored("key")` (JSON, переживает перезапуск; новое значение
  присваивать целиком) или `localStorage` (строки). Маленькое: весь стор перезаписывается при каждом
  изменении, на вебе переполнение молча не сохраняется. Секреты — `secureStorage`.
- **Общее между устройствами / пользователями, или серверу нужно знать**: `defineDb({ Model })` в
  `*.server.ts`; аккаунты — `.withAuth({ model: "User" })` → `db.auth.user()/requireUser()`.
  Без входа устройство различимо по `request.session`.
- Переменные модуля на сервере — не хранилище (воркер перезапускается после 15 мин простоя/деплоя).

## 6. Секреты

`env.NAME` читается в `*.server.ts`; в приложении — только `env.PUBLIC_*`. Локально — `.env` рядом
с `app.json`/`main.ts` (проверено: `lecodes call` видит ключ), на le.codes — `lecodes secrets push`
/ `set NAME` (нужен логин, только владелец). Нужен только для чужих API через `fetch`: самому `ai`
ключ не нужен. Нет ключа → `EnvError` (500); `"NAME" in env` проверяет без исключения.

## 7. Грабли

- `lecodes init` НЕ кладёт `.env` в `.gitignore` → дописать руками до первого секрета.
- `lecodes compile` не проверяет JSON-совместимость аргументов эндпоинтов (это делают сборка le.codes и `dev`).
- `fetch` в серверном коде — стандартный: `await res.json()` (типы проекта описывают клиентский
  синхронный `json()`, ошибка не ловится).
