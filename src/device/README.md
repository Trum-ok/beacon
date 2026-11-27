# device — ввод луча, жизненный цикл, датчики, вибрация

Импортирует только `core/`. Подключено в `src/boot.ts`: system `Input`, `installLifecycle()`, `installHaptics()`.

- `input.ts` — три источника за интерфейсом `AimSource` → нормированная точка `Aim` (u, v ∈ −1…1,
  u — вправо, v — к горизонту) → отображение в `BAY` (за край не выходит: u, v зажаты) →
  сглаживание `SMOOTH` (скорость догона растёт со сдвигом: тремор медленно, поворот быстро; ближе
  1 см — пятно встаёт на цель) → signal'ы `spot`, `inputKind`. Экспорт: `Input`, `AimSource`, `Aim`,
  `InputScript`, `SCRIPTS`, `playScript(script | null)`.
  - `tilt` (основной, где `device.motion` есть): yaw/pitch от «ноля» → u = Δyaw / `TILT.rangeYaw`,
    v = Δpitch / `TILT.rangePitch`, мёртвая зона `TILT.deadzone`. «Ноль» снимается через `TILT.settle`
    с после старта и после события `recenter` (тогда же `device.motion.recenter()`); до «ноля» и при
    телефоне отвесно пятно стоит. На `resume` датчик перезапускается, если ОС его остановила.
  - `finger` (где датчиков нет: симулятор, веб, desktop, headless): касание или ведение по сцене —
    экран целиком = акватория, верх — горизонт; полоса 5 % у краёв уже даёт край. Касания, которые
    забрал UI (рукоять, кнопки), сюда не доходят — в том числе в `phase` = `start`: экран старта
    (`ui/start.ts`) — кнопка на весь экран, касание зажигает ночь, а пятно не двигает (так и задумано:
    первый жест — «начать», дальше ведение). Пока работает наклон, палец пятно не двигает.
  - `script`: ключевые кадры `InputScript` линейно по `clock.frame` от включения (и от события
    `night`); при включении — `clock.setFixedStep(1/fps)` и `startNight(seed)`, при выключении шаг
    снова реальный. Сглаживание считает по `clock.dt` — тот же сценарий → те же кадры.
- `keys.ts` — `onKeyDown(fn)`: клавиши разработки/тестов (в `input.ts` имя `Input` занято системой).
- `lifecycle.ts` — `installLifecycle()`: `app` pause / resume → лог `[evt] app pause|resume` и
  события `pause` / `resume` на `bus`. Headless их не шлёт.
- `haptics.ts` — `haptic(style, why)` — единственный вызов `device.vibrate`, лог `[evt] haptic <стиль> <повод>`;
  `installHaptics()` — вибрация на события шины: `ship` → `lit` — `selection` (не чаще раза в 2,5
  игровых с на корабль), `docked` — `success`, `wrecked` — `heavy`; `warn` — `warning`; `lightning` —
  `thud`; `crank` — `light`. Звук на те же события — `audio/cues.ts`.
- `tilt.ts` — чистые помощники наклона: `startMotion(interval)`, `aim(q)` → `{yaw, pitch, flat}`,
  `deadzone`, `softLimit`, `wrapDeg`, `deg`. Ориентация заперта в landscape — пересчёта осей не нужно.

## Сценарий во flow

Клавиши: `Digit1`…`Digit9` — сценарий `SCRIPTS[n−1]`, `Digit0` — назад к живому вводу (наклон, иначе
палец). Шаг: `{ "key": "Digit1", "ms": 20 }`, дальше `frames`. Новый сценарий (видео-ночь) — дописать
в `SCRIPTS`; первый, `probe`, занят `tests/input.flow.json`, второй, `hold` (пятно в центре, сид 7), —
`tests/beam.flow.json`, третий, `guide` (сид 7: пятно ведёт корабль 1 в гавань, корабль 2 — на скалу,
ждёт, пока корабль 3 позовёт, и доводит в гавань корабли 3 и 4), — `tests/ships.flow.json`. Пока идёт сценарий, завод лампы не убывает.

## Лог

- `[evt] input <tilt|finger|script <имя>>` — смена источника;
- `[evt] tilt zero` — снят «ноль» наклона;
- `[evt] haptic <стиль> <повод>` — каждый импульс вибрации (`lit`, `docked`, `wrecked`, `warn`, `lightning`, `crank`);
- `[evt] spot x=… z=…` (м, 1 знак) — пятно сдвинулось больше 2 м с прошлой строки или встало на цель.

## Тесты

`input` — касание старта (`[evt] night`), палец (drag за край экрана → углы акватории), сценарий `probe` (выход за край зажимается,
центр), возврат к пальцу. Наклон — только на телефоне.
`sound` — `[evt] haptic …` на события ночи (вместе со звуком). Ощущение вибрации — только на телефоне (#6).
