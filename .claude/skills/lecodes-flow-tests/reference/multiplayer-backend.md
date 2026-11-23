# Flow: несколько клиентов, `call`, бэкенд, fixtures, боты

Дополнение к `../SKILL.md` (формат шага, expect, `save`, `clock`). Хосты и общий бэкенд с `lecodes dev` —
`.claude/skills/lecodes/reference/cli.md`; серверный код и ИИ — skill `lecodes-ai`.

## Несколько клиентов (headless, `lecodes test`)

`"clients": { "ann": {}, "bob": {}, "eve": { "height": 640 } }` запускает приложение на каждого
клиента: у каждого своё хранилище, сокет и токен сессии; можно задать свои `width` / `height` /
`device` / `safeArea` / `location`. Все работают с бэкендом проекта.

- Каждый шаг (кроме `clock` и `call`) говорит, где выполняется: `"client": "ann"`,
  `"clients": ["bob", "eve"]` или `"clients": "*"` (параллельно, один вердикт). После каждого шага
  все клиенты в одном и том же моменте времени.
- `{ "client": "bob", "offline": true }` — снять bob с сети (вызовы падают, сокет рвётся, `online`
  = false); `false` возвращает.
- `{ "restart": "bob" }` — перезапустить его приложение на том же хранилище (значения
  `signal().stored()` и сессия выживают, как при перезапуске телефона).
- `{ "clients": "*", "close": true }` — завершить клиентов (сокеты закрываются; `restart` открывает снова).
- `screenshot` на нескольких клиентах — ОДНА картинка: клиенты рядом в порядке конверта, каждый под
  своим именем.
- При падении кадр сохраняется для каждого клиента: `tests/.artifacts/<кейс>/<клиент>/failure.json` + `.png`.

```json
{ "clients": { "ann": {}, "bob": {} },
  "steps": [
  { "client": "ann", "tap": "create", "expect": { "screen": "lobby" }, "save": { "code": "room-code" } },
  { "client": "bob", "type": "code", "text": "${code}" },
  { "client": "bob", "tap": "join", "expect": { "text": "2 players" } },
  { "clock": "+46s" },
  { "clients": "*", "expect": { "text": "Time is up" }, "screenshot": "both.png" },
  { "call": "game.server.ts#join", "as": "guest", "args": ["${code}"], "expect": { "error": { "status": 409 } } }
] }
```

## `call` — серверная функция напрямую

`{ "call": "game.server.ts#submitVote", "as": "bob", "args": ["${code}", "x"], "expect": { "result": { "ok": true } }, "save": { "id": "players.0.id" } }`

- `as` — от имени устройства клиента bob (его токен сессии); имя, которого нет среди клиентов, —
  отдельное устройство (`"as": "guest1"`); список имён — по вызову на каждое, одновременно.
- expect: `result` (сравниваются только названные ключи), `error: { status?, message?, count? }`,
  `ok: <сколько ответили>`.
- Кейс только из шагов `call` / `clock` и без `clients` не запускает приложение: это серверный тест.
  В таком кейсе `call` обязан иметь `"as"` (иначе «a call in a case with no client names its caller»).
- Из терминала: `lecodes call <file#fn> [args] [--as <name>]`.

## Бэкенд в тестах

- `lecodes test` поднимает бэкенд проекта на СВОЕЙ базе, ПУСТОЙ перед каждым кейсом (flow
  регистрируется сам и не находит вчерашних данных). Шаг ждёт серверные вызовы, которые сам запустил:
  после сохраняющего тапа `wait` не нужен. Бэкенд-приложение тестировать настоящим бэкендом и
  несколькими `clients`, а не fixtures.
- Fixtures (`tests/fixtures.json`, только headless) — заглушки для экранов, которые зависят от
  бэкенда: шаблон URL → `{ status?, json?, text? }`; `*` — совпадение целиком, простая строка —
  подстрока, побеждает первое совпадение. Ключ может называть серверную функцию,
  `"game.server.ts#submitGuess"` (или `…%23submitGuess`): тогда тело — RPC-конверт,
  `{ "json": { "ok": true, "result": … } }`. Подписку `computed` замокать нельзя (она идёт по
  сокету к настоящему бэкенду). Для flow из `design/` `lecodes test` подгружает fixtures сам;
  файл сценария включает их ключом `"fixtures": "fixtures.json"` в конверте.

## Боты для мультиплеера

`lecodes dev --bots tests/bots.flow.json --var code=4821` — `clients` из flow подключаются к dev-бэкенду
как headless-игроки рядом с телефоном, в РЕАЛЬНОМ времени (`clock` запрещён, `wait` реально ждёт;
ждать человека — `"expect": {…}, "timeout": 600000`). Flow выполняется один раз, боты остаются в игре
до Ctrl+C (если flow не кончается `{ "clients": "*", "close": true }`). Упавший шаг печатается
(`[bots] ✗ …`), выполняется следующий. `--var` задаёт `${code}`; `"vars": ["code"]` в конверте
перечисляет нужные переменные, и `lecodes test` такой файл пропускает.
