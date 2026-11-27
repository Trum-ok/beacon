---
name: lecodes-flow-tests
description: Формат flow-тестов LeCodes (tests/*.flow.json, `render --script`): действия, expect, save/${…}, clock, clients, call, fixtures, боты, тестируемость приложения. Грузить перед тем, как писать, чинить или читать flow-тест, и когда упал `lecodes test` / verify.sh.
---

# Flow-тесты: формат сценария (tests/*.flow.json и `render --script`)

Флаги — `lecodes test --help` / `render --help`, `.claude/skills/lecodes/docs/api/cli/commands.md`;
команды и хосты (headless / `--sim` / `--desktop`) — `.claude/skills/lecodes/reference/cli.md`.
Рядом: `reference/multiplayer-backend.md` (clients, `call`, бэкенд, fixtures, боты),
`reference/games-input.md` (геймпад, мышь, `Input`, детерминированное время, nativeViews/location,
`pick`, hover/focus).

Сценарии гонять через `--script`, полезные сохранять как `tests/<имя>.flow.json` — это регрессионный
набор. Упавший шаг сохраняет кадр (JSON + PNG) в `tests/.artifacts/` — читать эти файлы, а не гадать.

## Шаг = одно действие + необязательный expect + выводы

**Действия** (по одному на шаг):
- UI: `tap`, `type` + `text`, `fill` (заполняет все пустые input — перед кнопкой, которая
  неактивна до заполнения), `scroll` [+ `by`], `wait` (мс, пусть просто пройдёт время),
  `hover` (мышь над узлом: `$hovered` + `onMouseEnter`; hover на другой узел его завершает).
- Игры: `frames` (N фиксированных шагов по 1/60, без сна), `drag` + `to` [+ `ms`], `hold` + `ms`,
  `key` + `ms` / `keyDown` / `keyUp` (KeyboardEvent.code: `"ArrowRight"`, `"KeyW"`, `"Space"`;
  кнопки мыши — тоже клавиши: `"MouseLeft"` / `"MouseRight"`). `look`, `mouseTo`, `wheel`, геймпад —
  `reference/games-input.md`.
- Время/клиенты/сервер: `clock` (ниже), `client(s)`, `offline`, `restart`, `close`, `call` —
  `reference/multiplayer-backend.md`.

**expect** (необязательный):
- `screen` (имя корневого узла экрана), `node` / `notNode`, `text` / `notText`,
- `value: { target, equals }`,
- `log` (строка `console.log` содержит подстроку),
- `paint: { "<name>": { color: "#rrggbbaa", fontSize: 18, present: [...], absent: [...] } }` —
  итоговый стиль именованного узла,
- `audio: { played, playing }`, `toast` (последнее сообщение `toast()`, в дереве его нет).

**Выводы**: `screenshot` [+ `clip`: имя узла или `{ x, y, width, height }`], `json`, `dump` (дерево
рантайма с боксом и итоговым стилем каждого узла, одинаковое на всех хостах).

**Цели** ищутся по `name` → точный видимый текст → подстрока → placeholder поля ввода. Именованная
цель `tap` / `hold` / `drag` / `hover` / `type` сама прокручивается в видимую область (шаг `scroll`
не нужен) и нажимается только там, куда доходит нажатие: если её закрывает другой элемент
(плавающая панель, подложка диалога) или она за экраном — шаг падает и называет, что сверху.
`{ x, y }` нажимается как есть; тап или drag по пустому месту уходит в 2D-сцену (у спрайта
`click` / `touchstart`, `ev.track()`).

**Ключи конверта**: `name`, `width` / `height`, `settle`, `fixtures`, `timeout`, `clients`,
`nativeViews`, `location`, `steps`, `vars`.

```json
{ "steps": [
  { "expect": { "screen": "home", "text": "Taps: 0" } },
  { "tap": "tap", "expect": { "text": "Taps: 1" }, "screenshot": "after.png" },
  { "key": "ArrowRight", "ms": 500, "expect": { "log": "hero x=" } },
  { "frames": 60, "screenshot": "hud.png", "clip": "hud" }
] }
```

## Ожидание встроено

`expect` САМ ждёт, пока условие выполнится: до `timeout` мс (по умолчанию 5000; на шаг или в
конверте), прокручивая кадры в темпе реального времени, так что ответы бэкенда успевают прийти.
`notText` / `notNode` проходят, как только выполнены. Упавший expect пишет, что было на экране.
Цель действия ожидается так же. Поэтому **никаких `wait` перед expect**: `wait` нужен только когда
должно пройти само время. `notLog` нет: «ничего не случилось» проверять счётчиком в тексте.

### Тайминг шагов — что сколько двигает

Флаги — `.claude/skills/lecodes/docs/api/cli/commands.md`, таблицы `render [file]` (~стр. 490–530) и
`test [name…]` (~стр. 552–581); формата шагов там больше нет — он весь здесь.
- `{ "frames": N }` — N фиксированных шагов по 1/60. «Подождать N кадров» — это он; T мс игры —
  `frames: round(T / 16.7)`.
- `{ "wait": T }` — T мс: двигает и кадры, и виртуальные часы (`Date.now()`). Для UI-задержек и таймеров.
- `{ "drag": from, "to": to, "ms": T }` — жест длиной T мс, кадры идут во время жеста (у нас 250–300).
  `hold` + `ms`, `key` + `ms` — нажатие держится T мс. Отклик ловить expect на том же шаге (дождётся
  до `timeout`) или следующим шагом `frames`.
- `"settle": T` (конверт) / `--settle T` — сколько максимум ждать промисы / таймеры / fetch / декод
  картинок перед снимком; кончается раньше, если всё затихло (это и есть «idle»). Шага `idle` нет.
- `"timeout"` — потолок ожидания expect (5000 мс), на шаг или в конверте.
- Анимация (`animateTo`, Timeline): не ждать `wait` «на глаз» — `expect` (log/paint/text) сам ждёт
  конечное состояние; кадр «в середине» — `frames` на нужную долю длительности, потом `screenshot`.
  `render` без `--script`: `--time <ms>` — кадр на этом времени анимации, `--no-after-animations` —
  кадр 0 вместо конечного.
- Нет: `notLog`, шага `idle`/`sleep`, «ждать до события» без expect.

## Переменные: `save` и `${…}`

`{ "tap": "create", "save": { "code": "room-code" } }` — после шага читает текст именованного узла
(у input — значение). Дальше `${code}` подставляется в любые строки последующих шагов (цели, `text`,
`args`, значения в expect), `${client}` — имя клиента, на котором идёт шаг. Переменная, которую не
сохранил ни один предыдущий шаг, — ошибка с указанием шага.

## Одни часы на кейс

`Date.now()` / `new Date()` / `performance.now()` в приложении читают виртуальные часы flow (старт —
реальное время начала кейса), бэкенд — тоже. `wait` двигает и то и другое на свои мс.
`{ "clock": "+92s" }` (`"+1500ms"`, `"+2m"`) ПРЫГАЕТ на всех клиентах и сервере сразу, без кадров:
таймеры, которые должны были сработать, срабатывают один раз, как на уснувшем телефоне (`setLoop`
видит один длинный кадр; 2D/3D-симуляции этот промежуток не считают). Чтобы пройти серверный
дедлайн, прыгать на его длину плюс запас: между шагами часы сервера идут в реальном времени.

- Только headless: на `--sim` шаг `clock` выполняется как «(empty step)».
- Pause/resume в headless не приходят (`app.state` всегда `active`). «Свернул / погас экран»
  моделируется `{ "clock": "+120s" }` — ловить разрыв по `dt` / `Date.now()` в цикле.
- «ОС убила приложение в фоне»: `{ "clients": "*", "close": true }` → `{ "clock": "+300s" }` →
  `{ "restart": "<клиент>" }` — холодный старт на том же `localStorage` (нужны `clients`; без
  `close` время отсутствия будет 0).

## Как сделать приложение тестируемым

- Интерактивным элементам — `name` (`.named("login")` или `el.name`, это не ключ стиля); корень
  экрана — id экрана (его читает `expect.screen`). С папкой `design/` сохранять id экранов и `name`
  активаторов из дизайна: `lecodes test` сам сверяет навигацию (правила в `design/CLAUDE.md`).
- Визуальное состояние — `$class` в стиле (`$pressed`, `$hovered`, `$focused`, свой `$selected`
  через `el.class.selected = true` или `.class({ selected: () => … })`); состояния взаимодействия
  читаются как `button.isPressed` / `button.isHovered`. Flow проверяет ЭФФЕКТ через `expect.paint`
  на именованном узле (итоговые `color` / `backgroundColor` из dump), никогда не имя класса — это
  работает и headless, и нативно. Hover и фокус — `reference/games-input.md`.
