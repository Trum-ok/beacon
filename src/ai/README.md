# ai — записки капитанов и журнал смотрителя

Импортирует только `core/`. ИИ — только в `*.server.ts` через `ai.send<T>`, один вызов на рассвете;
игра его не ждёт: итог «спасено N из M» на экране сразу, записки догружаются.

- `dawn.ts` — `installDawnNotes()` (подключает `src/boot.ts`): на событие `dawn` берёт `report`,
  зовёт `writeDawn` и пишет `dawnNotes` (единственный писатель); на событие `night` обнуляет
  `dawnNotes`, ответ, опоздавший к следующей ночи, выбрасывает (`[ai] dawn late`). Клиентский фоллбэк
  (заготовка из `notes.ts`): offline / 500 / 429 транспорта (`[ai] dawn client-fallback: <status>`),
  таймаут `AI_TIMEOUT_MS` = 8 с (`… timeout`), чаще раза в 5 с (`… rate`, лимит платформы). Лог:
  `[ai] dawn source=ai|fallback [reason=…]`, потом `[ai] dawn notes=N source=…` — записки в `dawnNotes`.
- `dawn.server.ts` — эндпоинт `writeDawn(report: NightReport)` → `{ notes, log, source, reason? }`:
  `ai.send<Dawn>` (голос: рыбак простой и тёплый, грузовой — сухой и вежливый; без смертей — разбитые
  ушли на шлюпке). Ответ чистится `cleanDawn`. Любой `AiError`, кроме `invalid`, → заготовка с
  `reason` (`unavailable` локально всегда, `busy`, `credits`, `budget`, `incomplete`; `empty` — ИИ не
  дал ничего годного); `invalid` — наш баг, 500.
- `notes.ts` — общий для клиента и сервера, без SDK: заготовки по сиду (`fallbackDawn`, `fallbackNote`
  — по `lostTimes` и `nearMiss`, `fallbackLog` — по исходам, с именами кораблей) и `cleanDawn`: записки
  только спасённым (по имени из `report`, порядок флота, одна на корабль, ≤ `NOTE_MAX` = 120 символов),
  спасённому без записки — заготовка, журнал ≤ `LOG_MAX` = 260. Имя скалы — в «ёлочках», без склонения.

Тесты: `dawn` — пустой флот: рассвет → `[ai] dawn source=fallback reason=unavailable` → журнал-заготовка
на экране (кадр `dawn-fallback.png`); серверные `call` с подготовленным `report` — заготовки с именами
(рыбак / грузовой, `lostTimes`, `nearMiss`, разбитые, все дома) и 400 на кривой `report`; вторая ночь
offline → `client-fallback: 0`. `dawn-ai` — fixtures на ответ ИИ (4 записки): три на экране + «и ещё
1 записка», кадр `dawn-ai.png`; «Ещё ночь» убирает записки. Настоящий ИИ — только на le.codes (#7).
