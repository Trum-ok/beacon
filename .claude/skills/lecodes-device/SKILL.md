---
name: lecodes-device
description: Устройство и платформы LeCodes: device.motion (наклон, attitude, «взял/положил», панорама), vibrate, app pause/resume/фон/ориентация, время между запусками, чего нет (keep-awake, фон) и обходы, звук/уведомления/Torch/safe area по платформам, матрица «что где работает» (iOS/Android/web/desktop/headless; viewer или своя сборка), запуск на телефоне/симуляторе/в браузере, публикация по QR. Грузить при вопросах про датчики, платформы, фон и запуск на устройстве.
---

# LeCodes: устройство, платформы, жизненный цикл

Сверено с доками и `.lecodes/types` 2026-11-24 (cli 2.14.3); «проверено» = headless `lecodes test` /
`render --sim`, на телефоне — ничего. Рядом: `reference/recipes.md` (проверенный код), `reference/platforms.md`
(звук, уведомления, Torch, viewer vs своя сборка, прочее устройство, запуск). Flow — `lecodes-flow-tests`;
3D — `lecodes-3d`; логин/push/публикация — `lecodes-ai`.

## 1. Что где работает

Viewer — приложение LeCodes (QR от `lecodes dev` / ссылка публикации); своя сборка — `lecodes app
init/sync/build` (Xcode / Android Studio); web — `dev --web`, web player, браузер телефона.

| API | Телефон, viewer | Своя сборка | Web | Desktop / `--sim` | Headless test |
|---|---|---|---|---|---|
| `device.motion` | да (нужен гироскоп) | да | нет | нет | нет |
| `device.vibrate(style)` | да (iPad — тишина) | да | одно «бзз» на все стили | no-op | no-op |
| `device.platform` | `ios`/`android` | то же | `web` | `desktop` | `web` |
| `app` pause/resume | да; код стоит до resume | да | скрытая вкладка | только свернуть окно | не бывает, `state='active'` |
| `app.setOrientation` | да | да | только в fullscreen | игнор | игнор |
| `app.splash.hold()` | `false` | да (≤ 5 с) | `false` | `false` | `false` |
| `device.statsOverlay` | Android: fps/even/cpu, iOS: fps/cpu | то же | `false` | счётчик кадров | `false` |
| `AudioPlayer` | да (см. фон ниже) | да | да, звук после первого тапа | без `time`/`completed` | молчит, `expect.audio` |
| `audio` (микшер игр) | только iOS; Android no-op | iOS | нет | да | `supported=true` |
| `BackgroundAudio` | да, играет при блокировке | **пока нет** | да (решает браузер) | нет | нет |
| `notifications` (локальные) | да | да | нет | нет | нет |
| `Push` | да + бэкенд + логин | да | нет | нет | нет |
| `Torch` | да (не в iOS-симуляторе) | да, plugin в app.json | нет | нет | нет |
| `localStorage` | да, **общий на все проекты** | свой | localStorage браузера | да | на клиента, переживает `restart` |
| Свой нативный плагин | нет | да | нет | desktop: .dll/.so | нет |
| Keep-awake | **нет нигде** (см. §4) | только своим плагином | нет | — | — |

- `safe-top/bottom/left/right`, `comfort-*` в `.style()` — вырезы и системные бары; 0 на desktop.
- Плагины (`torch`, `background-audio`, `push`): viewer — всегда; своя сборка и браузер — только из
  `app.json` `"plugins": {"torch": "*"}` (`lecodes compile` предупреждает).
- Столбец headless и `platform` на `--sim` — проверено. `--sim`: тапов по UI нет, шаг `clock` пустой.
- iOS-симулятор: датчиков движения и вибрации нет (не проверено).

## 2. `device.motion` — ловушки

Сигнатуры — `docs/api/runtime/device.md`. Неочевидное:

- `gravity` — в g, **экранные** оси (x → вправо, y → вниз), (0,0,0) до старта; `attitude` — Quat, мир
  Y-up, поворот экрана учтён (`camera.quaternion = attitude`); `recenter()` — только yaw.
- Событий нет: опрашивать каждый кадр (`setLoop` / `System.update`). `interval` — нижняя граница
  частоты (умолч. 1/60). `frame: 'device'` — сырые оси, `recenter` no-op. Диалога разрешения нет.
- `gravity.z` не документирован → наклон = `Math.hypot(g.x, g.y)` (0 плашмя, 1 вертикально, от
  поворота экрана не зависит).
- World-кадр следует за ориентацией UI → при повороте `attitude` скачет → запереть ориентацию
  `app.setOrientation(…)`. «Маяк» — горизонтальное: `'landscape'` (`src/boot.ts`); тесты и кадры — 844×390.
  Прошлый сэмпл — копией `new Quat(a)` (живой ли объект, доки молчат); `prev.angle(a)` — рад.
- Батарея: `interval: 1/30`, `device.setFrameRate(30)` (в `.d.ts` есть, в доках нет). `setFrameRate` и
  `statsOverlay` — состояние хоста: во viewer переживают смену проекта → вернуть `setFrameRate(0)`.

**Детектор «взял/положил», панорама (камера = `attitude`, фоллбэк — свайп), шов для тестов
(`src/sensors.ts` — единственный читатель датчика + `Input.key('KeyH')`)** — проверенный код и почему
так — `reference/recipes.md`; пороги на телефоне НЕ проверены (подбирать, выводя tilt/turn текстом). Время и «ОС убила приложение» в тестах
(`clock`, `close` → `restart`) — skill `lecodes-flow-tests`, «Одни часы».

## 3. Жизненный цикл и время

- `app.addEventListener('pause' | 'resume')`, `app.state`: на iOS/Android после `pause` код не идёт вообще (таймеры, fetch
  ждут), фоновых задач нет — в `pause` остановить работу, не начинать.
- **Не писать `localStorage` в `pause`**: запишется лишь при возврате, при убийстве ОС пропадёт.
  Писать по изменению; `lastSeen` — раз в ~10 с из цикла (стор переписывается целиком).
- Рекап — по `Date.now()`; разрыв ловить в цикле (`now - lastTick > 5000`): один путь для pause,
  погасшего экрана и `clock` в тестах (в headless pause/resume нет). Холодный старт — `Date.now() -
  lastSeen`. На resume: `if (!device.motion.enabled) start()`, `recenter()`. В вебе `setLoop` dt обрезан
  до 0.1 с — реальное время только `Date.now()`.
- Ключи с префиксом проекта (`trail.lastSeen`): во viewer `localStorage`/`secureStorage` общие на все проекты.

## 4. Чего нет — и обходы

- **Keep-awake: API нет** (`index.md#not-available`; в доках app/device/notifications/background-audio —
  тоже). Экран гаснет по таймеру ОС → `pause` → код стоит. Обходы по надёжности: (1) пользователь
  ставит автоблокировку «Никогда» (iOS: Экран и яркость → Автоблокировка; Android: Экран → Тайм-аут) —
  подсказка в онбординге, на демо — плюс зарядка; (2) гаснущий экран не должен ломать: рекап по меткам
  (§3), напоминание — `notifications.schedule({ at })`, срабатывает при закрытом приложении; (3) видео:
  по докам iOS и браузеры обычно держат экран при видео системного плеера, Android — нет; что держит
  беззвучное зацикленное `UIVideo`, доки НЕ подтверждают — проверено (#52): на Android экран НЕ держит; (4) своя сборка +
  нативный плагин (`api/cookbook/native-plugins.md`, `lecodes plugin gen`, `app sync`) — но там нет
  `BackgroundAudio`, а во viewer/вебе нет своего плагина: не совместить.
- Фон: выполнения, геолокации, загрузок нет. Звук при блокировке — только `BackgroundAudio` (код всё
  равно стоит; `status()` на resume).
- Яркость, системная громкость, шагомер/Health, Bluetooth, TTS, вибрация произвольной длины (только
  стили) — нет. Полный список — `docs/api/index.md` → `## Not available`.

## 5. Запуск на устройствах и публикация

Команды и хосты — `.claude/skills/lecodes/reference/cli.md` («На устройстве»), флаги —
`docs/api/cli/commands.md` → `lecodes dev`; `--host`, симулятор, что видит открывший ссылку —
`reference/platforms.md` → «Запуск и публикация». `/web/` в браузере телефона — `platform = web`, датчиков
нет. **Публикация — с логином** (делает пользователь): `lecodes publish` → `le.codes/qr/<код>`.

## 6. Грабли

- `lecodes web dev --https` (Web Lite; 3D рисует, хотя `--help` говорит обратное — проверено #10) обещает браузеру «motion sensors»,
  но по `device.md` `device.motion` в вебе `available=false` — не рассчитывать.
- iOS: переключатель «Без звука» глушит `AudioPlayer`; iOS останавливает его в фоне, Android — нет.
