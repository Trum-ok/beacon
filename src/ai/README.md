# ai — серверные функции ИИ и фоллбэки

Импортирует только `core/`. ИИ — только в `*.server.ts` через `ai.send<T>` (типы и каталоги —
`DESIGN.md` → «Роль ИИ»). Слушатели `wireAi()` / `wireJournal()` подключает `src/boot.ts`.

- `camp.ts` — типы `CampThought` / `CampContext` / `Sourced<T>`, заготовки `FALLBACK_THOUGHTS` /
  `TASK_THOUGHTS`, `fallbackThought`, `cleanThought` (общие для клиента и сервера).
- `thought.server.ts` — `thinkAtCamp` через `ai.send<CampThought>`, на `AiError` — заготовка.
- `thought.ts` — `campThought()` (никогда не бросает: таймаут 2.5 с, не чаще раза в 5 с) и `wireAi()`
  (первый привал — всегда, дальше не чаще раза в 8 игровых минут; показ — когда герой сел,
  `bus "sit"` → `bus "thought"`). Образец для остальных вызовов ИИ.
- `journal-shared.ts` / `journal.server.ts` (`writeJournal`) / `journal.ts` (`wireJournal()`, таймаут
  3 с) — запись журнала в финише так же: по `bus "mode"` → finish → `localStorage` и `bus "journal"`.

Тесты: `thought*` — мысль на привале: заготовка, ответ ИИ, busy, таймаут, частота, серверный `call`
(fixtures `*.fixtures.json`); `finish*` — лагерь и итог: заготовка, ответ ИИ, busy, серверный `call`.
