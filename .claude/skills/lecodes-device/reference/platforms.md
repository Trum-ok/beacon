# Платформы подробно: звук, уведомления, torch, viewer vs своя сборка, запуск

Выжимка из `docs/api/runtime/{media,audio,notifications,app,storage,device}.md` и
`docs/api/plugins/{background-audio,torch,push}.md` (копия 2026-11-24). Сигнатуры —
`.lecodes/types/types/runtime/*.d.ts`, `types/plugins/gen/*/`. Запуском проверены только строки с
пометкой «(проверено)» — headless или `--sim`.

## Звук: три API

| | `AudioPlayer` (`media.md`) | `audio` (`audio.md`) | `BackgroundAudio` (плагин) |
|---|---|---|---|
| Для чего | звуки приложения, музыка, озвучка | микшер игры: много эффектов, pitch, шины | одна запись, играющая в фоне и при блокировке |
| iOS | да; «Без звука» глушит; в фоне/при блокировке ОСТАНАВЛИВАЕТСЯ | да | viewer — да, своя сборка — пока нет |
| Android | да; в фоне играет, но `completed` ждёт возврата | no-op | viewer — да, своя сборка — пока нет |
| Web | да; первый звук только после тапа/клика | нет | да (решает браузер) |
| Desktop | да; `time`/`duration` = 0, `completed` не приходит | да | нет |
| Headless | молчит; `playing` следует play/pause; `expect.audio` | `supported=true` (проверено) | `supported=false` (проверено) |

- `AudioPlayer` флага поддержки нет: где плееров нет, вызовы молча ничего не делают. Тап-звук:
  создать один раз, перед `play()` — `time = 0` (иначе на iOS доигравший плеер молчит).
- Одинаково везде: на `pause` — `music.pause()`, на `resume` — снова `play()`.
- `BackgroundAudio`: `app.json` `"plugins": { "background-audio": "*" }` (viewer имеет всегда; App
  Store отклоняет приложение с фоновым режимом, который не используется). API:
  `play({ src: 'https://…', title, artist?, position? })`, `pause/resume/stop/seek`, события
  `state` (`idle|loading|playing|paused|ended|failed`), `duration`, `position` (2/с, только пока есть
  слушатель). На `resume` приложения — `BackgroundAudio.status()`. НЕ ставить на паузу в `pause`.
  `src` — только http(s) URL (не `asset()`). Фоллбэк: `if (!BackgroundAudio.supported) new AudioPlayer(src).play()`.
  Код приложения в фоне всё равно не выполняется — это только звук.

## Локальные уведомления `notifications` (iOS/Android; web/desktop/headless — нет)

API (`schedule({ id, title, body, at, repeat, url, data })`, `onTap`, `cancel/cancelAll/pending`) —
`docs/api/runtime/notifications.md`. Ловушки:

- `url` уведомления НЕ приходит в `app.launchUrl` / событие `url` — роутить самому по `tap.id` / `tap.data`
  (`data` ≤ 2 КБ JSON; `repeat` требует `at`; без `at` — показать сейчас; тот же `id` заменяет).
- Первый `schedule` сам спрашивает разрешение; отказ → reject `e.message === 'denied'` →
  `permissions.openSettings()`; без диалога — `permissions.query('notifications')`.
- Во viewer у каждого проекта своё расписание, но разрешение — общее, viewer-а.
- Android может опоздать на несколько минут, iOS — точно. Баннер показывается и при открытом
  приложении — для своего таймера на открытом экране брать таймер.
- Напоминание срабатывает, даже если экран погас и код стоит.

## Torch (плагин `torch`; iOS/Android)

API — `docs/api/plugins/torch.md`. `app.json` `"plugins": { "torch": "*" }`; разрешения не нужно.
`Torch.supported` — флаг хоста; кнопку показывать по `await Torch.available()` (false: веб, iOS-симулятор,
большинство планшетов). Ошибка `busy` — фонарь занят камерой. `Torch.onChange` — выключила система.

## Viewer (LeCodes app) против своей сборки (`lecodes app`)

| | Viewer по QR/ссылке | Своя сборка |
|---|---|---|
| Плагины | все первые-стороны, независимо от app.json | только перечисленные в app.json |
| Свой нативный плагин | нет | да (`lecodes plugin gen`, `app sync`) |
| `BackgroundAudio` | да | пока нет |
| `localStorage`, `secureStorage` | общие для всех открытых проектов | свои |
| Разрешение уведомлений | viewer-а, общее | своё |
| `app.splash.hold()` | `false` | держит до 5 с |
| `urlScheme`, `app.launchUrl` | только le.codes-ссылка проекта | своя схема `myapp://` |
| `app.host.version` | версия viewer-а | своя |
| `app.quit()` | домой во viewer | Android — в фон; iOS — ничего |
| `statsOverlay`, `setFrameRate` | состояние хоста, переживает смену проекта | — |

Своя сборка: `lecodes app init ios --team <ID>` / `init android`, `lecodes app sync`,
`lecodes app build ios` — нужны Xcode / Android Studio, облачной сборки нет. Push без ключей:
`lecodes pn send "…"` (логин).

## Прочее устройство

- `device.platform` — модель ввода, не ОС: Mac = `desktop`, браузер телефона = `web`.
- `device.width/height` — логические px, могут быть 0 до первой раскладки → перечитывать в
  `device.addEventListener('resize', (w, h) => …)`; headless 390×844.
- `device.online` + события `online`/`offline` (headless всегда `true`).
- `device.setPreciseTouch(true)` — только iOS, только указатель `Scene2D` (рисование).
- `device.vibrate(style)`: `light medium heavy soft rigid thud` (удар), `success warning error`
  (исход), `selection` (тик значения), `tick` (системный Android, на iOS = `rigid`). Длительности нет.
  На Android сила — от производителя; системная настройка тактильного отклика уважается.
- `device.statsOverlay = true` — строка fps над всем (полезно на демо проверить батарею/плавность).
- `app.addEventListener('keyboard', (h, ms) => …)`, `app.keyboardHeight` — экранная клавиатура.
- `app.setOrientation('portrait' | 'landscape' | 'auto')` — на время запуска; сбрасывается при выходе.
- Safe area в стилях: `pt: 'safe-top'` (сырая вставка), `pt: 'comfort-top'` (вставка + запас,
  правильный и для iOS, и для Android-баров); `px: 'comfort-x'` — заодно поля страницы. В flow у
  клиента можно задать `safeArea` (см. skill `lecodes-flow-tests`).
- Касания для фоллбэков: UI — `UIButton.onClick/onTouchStart/onLongPress`; сцена —
  `scene.addEventListener('click' | 'touchstart', ev)`, `ev.clientX/Y`, `ev.track({ onMove, onEnd,
  onCancel })`; щипок/поворот — `trackGesture(target, { onMove(g) })` (`g.scale`, `g.rotation`).
  `deltaX` в вебе считается от точки касания, на остальных — от прошлого move: брать
  `p.clientX - ev.clientX`. В headless 3D-узлы не попадаются (`target` = null), сцене событие приходит.

## Запуск и публикация — то, чего нет в `lecodes/reference/cli.md`

- `dev` без логина; QR с неверным LAN-адресом → `--host <ip>` (порт 4499). Ошибка сборки откатывает к
  последней рабочей, URL стабилен между запусками. `/web/` открывается и в браузере телефона, но там
  `platform = web`, датчиков нет.
- Симулятор не держать запущенным надолго (`--time N --png` — разовый прогон). LeCodes app в
  симулятор здесь не ставился — `dev --ios` не проверен. adb на этом Маке нет → Android только по QR.
- Публикация «Маяка» — только из `larp-publish` (`CLAUDE.md`, «Параллельные сессии»), `link` не делать.
  Как заводили проект (2026-11-26, #10): `lecodes link --name "…"` (создаёт проект, файлы репо не
  трогает) → `lecodes push --publish -m "…"` — ~4 с, `✓ Published 1.0.0 · https://<handle>.le.codes`
  + `QR https://le.codes/qr/<handle>`; каждый publish обновляет ту же ссылку у всех.
  - Компьютер: страница с QR, кнопками сторов и телефоном в рамке (iframe
    `https://<handle>.le.codes/player/?src=/app.js`). Рамка видна при ширине окна ~800 px, на 1000 px не появилась.
  - **Телефон без приложения** (Android UA, эмуляция): и `le.codes/qr/…`, и `https://<handle>.le.codes` →
    «You need the le.codes app» + кнопка `intent://…package=com.letary.lecodes` + только App Store (Google Play
    на этой странице нет). По умолчанию приложение в браузере **не запускается**.
  - **Web version** — редактор le.codes → проект → Publishing → переключатель «Web version» (в CLI флага нет;
    у прошлого проекта `lr52rs10` был включён 2026-11-26; у `cs2lky0e` — проверить). С ним на странице появляется «Open in browser» →
    `https://<handle>.le.codes/` запускает **Web Lite** (`/lite/2/lite.js`), а не wasm-плеер. Загрузка шаблона
    ~3,5 с: lite.js 127 КБ + app.js 17 КБ + шрифт 37 КБ.
  - Web Lite **рисует 3D** (проверено локально `lecodes web build` + `web preview`: Scene, Mesh, Light,
    `scene.widgets` — canvas), хотя `lecodes web --help` пишет «3D and 2D scenes are not shown yet» —
    устарело. Сцена догружает `scene3d` ~300 КБ + IBL ~520 КБ. В Web Lite нет тумана, renderScale,
    setDepthEffects, LOD, небо — плоский цвет (`docs/api/3d/scene.md`). `device.motion.available=false` —
    в браузере ввод только касанием (наклона нет).
  - Живой Android (2026-11-26): QR камерой с приложением LeCodes — проект открылся сразу; без приложения —
    страница с предложением установить и кнопкой «Open in browser» (Web version включён) — по ней проект
    открылся в браузере. iPhone не проверен.
  - Обход без Web version: `https://<handle>.le.codes/player/?src=/app.js` — полный wasm-плеер прямо в мобильном
    браузере (шаблонный UI работает, тап проходит). ~1,1 МБ (wasm 714 КБ, шрифт 221 КБ, player.js 147 КБ)
    + сборка.
  - Галерея le.store — `store.le.codes/publish` (веб, нужен username). Релизы/откат, первый publish — skill
    `lecodes-ai`, `reference/deploy.md`.
