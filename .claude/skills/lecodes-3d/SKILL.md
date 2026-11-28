---
name: lecodes-3d
description: 3D на LeCodes: Scene (небо, туман, IBL, свет, тени), Mesh/InstancedMesh, Model/Animator/IK/Locomotion, камера и Timeline-проезды, постобработка, частицы, физика и raycast, Terrain/Foliage/Noise, процедурный мир, производительность 3D на телефоне, проверка кадра (`render --desktop`, `--view`, `--sim`). Не для UI, 2D, бэкенда и файлов ассетов.
---

# LeCodes 3D

Сначала ядро — skill `lecodes` (машина, verify.sh, правила SDK). Здесь только 3D.
**Сигнатуры 3D (перф, экран↔мир, меши, материалы) — сначала `reference/api-map.md`, потом grep.**
Пути доков — от `.claude/skills/lecodes/docs/`; точные сигнатуры 3D — `.lecodes/types/types/gl/`
(`Scene.d.ts`, `Light.d.ts`, `Particles.d.ts`, `terrain/`, `physics/`, `animation/`…). **Типы новее
доков**: при расхождении верить типам (пример — `sun.direction`, §5). Каждая страница доков кончается
разделом **Pitfalls** — читать его вместе с API.
По требованию: `reference/api-map.md` — задача → страница → API; `reference/procedural-world.md` —
бесконечная тропа кусками, сид, биомы, время суток, камера-режиссёр, погода, профили качества.
Соседи: ассеты (FBX → GLB, doctor `--lod`, retarget, `assets sky`) — `lecodes-assets`; `device.*` —
`lecodes-device`; формат сценариев — `lecodes-flow-tests`.

## 1. Проверка 3D (проверено 2026-11-24, cli 2.14.3, desktop 2.2.8)

Команды и хосты — `lecodes/reference/cli.md` («Нативные хосты»). 3D-добавки:
- **headless** (`render -o x.json`, `lecodes test`, < 1 с): 3D как JSON `scene3d` (камера, узлы,
  материалы, свет, bloom), логика, физика, `[evt]`. Нет: пикселей, InstancedMesh, Foliage, Locomotion
  (персонаж стоит, `loco.state` всегда `idle`), DynamicBone, 3D-треков Timeline, теней.
  `[gl-lite] … not supported` в stderr — норма.
- `render --map m.png` (headless): вид сверху + `m.json` (XZ-контур, диапазон Y, имя/путь, цвет);
  InstancedMesh в карту не попадает.
- **`--sim --script`** (< 1 с): настоящие physics / animation / Locomotion; только `expect.log/paint`,
  шаг `screenshot` → ошибка.
- **`--desktop`** (5–8 с): Filament — пиксели, тени, туман, постобработка, частицы. Окно по умолчанию 390×844
  (портрет), альбом — `--width 844 --height 390` («Маяк» горизонтальное: кадры только так). `--entry tools/bench.ts` — другая точка входа
  (сцена-стенд). `--out-dir shots` — куда писать скриншоты шагов. `CREATOR_PERF=1 … --logs` → строка
  `[perf]`: fps, cpu tick, update, gpu ms, visible.
- **Свой `.mat` (вода `assets/shaders/water.mat`) + `--desktop` на Mac → segfault** («not built for desktop»):
  CLI собирает metal только мобильным. Обход — `scripts/desktop-shaders.sh` (пересобирает
  `_metal.filamat` с `-p all`, только локально); **его зовут сами `lq.sh … render --desktop` и
  `verify.sh --3d`** — руками не нужно. Падает снова, если звать хост мимо них или после правки
  `water.mat` (новый хеш — новый `.filamat`, патч не переносится) — следующий запуск через lq.sh
  пересоберёт. Телефоны и публикацию не касается. Если в выводе всё же `[crash] SIGSEGV` — CLI после
  этого висит (`--script`), lq.sh его убивает через 5 с (skill `lecodes`, «Очередь»).
- Логику — `[evt]`-логами + `expect.log` в headless; Locomotion / ноги — `--sim`; картинку —
  `--desktop` / `verify.sh --3d`.

**Какой рендер.** `--desktop` — ~10 с на запуск, headless — ~3 с; на `--desktop` уходило больше всего
времени снимков (276 запусков ≈ 80 мин). Поэтому:
- Сработало ли событие, где корабль, что в HUD, текст и раскладка UI — headless (`[evt]`, JSON
  `scene3d`, PNG UI). `--desktop` — только когда вопрос в пикселях: свет, цвет, туман, читаемость кадра.
- **Нужно несколько кадров — один запуск `--desktop --script`** со `screenshot` в нескольких шагах
  (`--out-dir`), а не отдельный `render` на каждый кадр или вариант. Варианты параметра (цвет, сила
  тумана) — переключать в сценарии клавишей/событием, если приложение это умеет.
- Кадр после правки света/цвета — сначала один, посмотреть, потом пачка; не перебирать вслепую.

Сценарий (все шаги проверены на `--desktop`):
```json
{ "steps": [
  { "frames": 30, "expect": { "log": "[evt] hero z=" }, "screenshot": "f30.png" },
  { "key": "F9", "ms": 16, "expect": { "log": "[evt] debug clear" } },
  { "view": "iso", "screenshot": "iso.png" },
  { "camera": { "at": [6, 4, 2], "lookAt": [0, 1, -4], "fov": 40 }, "screenshot": "cam.png" },
  { "camera": "off" },
  { "frames": 1, "screenshot": "part.png", "clip": { "x": 0, "y": 400, "width": 390, "height": 300 } }
] }
```
- **На `--desktop --script` до первого шага прокручиваются `--frames` кадров (по умолчанию 60)**:
  скриншот после `frames: 30` покажет уже событие 40-го кадра. Точная привязка («до/после») → `--frames 1`.
- Время в сценарии — фикс. шаг 16 мс (`--fixed-dt`); простой `render --desktop` идёт по настенным часам.
- `clip` в шаге — объект `{x,y,width,height}` или имя UI-узла; строка `"0,400,390,444"` — ошибка.
  `key` без `"ms"` → «"ms" must be a number».
- Кроме шаговых, в cwd пишется финальный `screenshot.png` — не коммитить.
- **Камеры осмотра (`view`/`camera`) видят туман и виньетку**: `view iso`/`top` на большой сцене в
  тумане — сплошной серый. Держать отладочную клавишу: `scene.setFog(false); scene.postProcessing.reset()`
  + лог, или близкий `camera`.
- PNG смотреть Read. Несколько кадров — склеить и смотреть один (экономит токены):
  `magick montage a.png b.png c.png -tile 3x1 -geometry 260x563+4+4 m.png`.

## 2. API

Какая страница доков и какой API под задачу — `reference/api-map.md`.

Самое частое, коротко:
```ts
node.x += 2 * dt                      // трансформ — значения: const p = node.position; p.x = 1 — НИЧЕГО не делает
const tpl = await Model.load(asset('./assets/hero.glb')); const b = tpl.clone()   // грузить раз, дальше clone()
box.aspect(Shape, { box: [0.5, 0.5, 0.5] }).aspect(Physics)   // Shape ПЕРВЫМ; box = ПОЛУразмеры ({} = по мешу)
inst.setAt(i, { position, rotation: Quat.fromEuler(0, yaw, 0), scale }); inst.commit()
  // не eulerAngles: переводит в радианы дважды (90° → ~1.6°). Материал InstancedMesh по умолчанию unlit
  // (белый/плоский) → inst.material = Material.lit(…)
cam.position = cam.position.lerp(goal, 1 - Math.pow(0.02, dt))   // сглаживание, не зависящее от FPS
new Node().aspect(Follow, { scene })  // аспекту, навешенному кодом, сцену передать явно (иначе this.scene undefined)
```

## 3. Архитектура игры

До кода прочитать целиком `api/cookbook/project-architecture.md` (main.ts → boot.ts со списком систем,
config.ts, input.ts-шов, аспект = узел / система = сцена, `StateMachine` в `GameMode`, `[evt]`-логи).

## 4. Производительность на телефоне

Стоимость 3D почти вся попиксельная. Рычаги по убыванию отдачи (`api/3d/scene.md` → «Render cost»):
- `renderScale: 0.6–0.8` (UI остаётся чётким; рантайм — `scene.setRenderOptions(scale, dyn)`).
  `dynamicResolution: true | {min}` — только когда кадры опаздывают; в headless/тестах не включается.
  `antialias: 'taa'` + `taa: {upscale: 0.75}` — дешевле MSAA и чётче, чем `renderScale`. На мобиле AA по
  умолчанию выключен; 4× MSAA — главная статья после разрешения.
- Тени: `shadowsQuality` 1 (PCF; 3 = PCSS — не для телефона), `shadowDistance` 25–40, каскады 1;
  траве/мелочи `castShadows: false`. Параметры тени задаются при создании солнца.
- Постобработка: SSR — луч на пиксель (и без своего `.mat` ничего не отражает) — не на телефон; AO
  окупается в интерьерах и кучах пропсов, на открытом солнце почти не виден; bloom/виньетка дёшевы.
  Грейдинг (`toneMapping`, `contrast`, `saturation`, `whiteBalance`, `lut`, `shadows/midtones/highlights`)
  бесплатен в кадре, но **каждое изменение — перепечка 32³ LUT на CPU**: ~2 мс/кадр на M1 (на телефоне
  больше) при записи каждый кадр → менять раз в 5–10 кадров или ступеньками; значения квантуются до
  1/1000 (мелкие шаги не печёт); смена `.cube`-LUT — одна перепечка. Туман и цвет/интенсивность света
  каждый кадр — ~0.5 мс, нормально.
- Дальность: `camera.far` + туман (`density`, `maxOpacity`, `cutoff`) прячет горизонт и выгрузку кусков.
- Много одинаковых объектов: `InstancedMesh` (1 draw / 64 копии, отсечение по чанкам) или `Scatter`;
  модели — `clone()`; LOD — `lecodes assets doctor --lod`, `scene.setLodBias(1.5–2)`,
  `scene.setLodCulling(0.01)`, `Foliage.fade(model, 30, 40)`. `setDepthEffects(false)` −12 % (частицы
  станут жёсткими, декали пропадут).
- Первый кадр: `await scene.precompileShaders()` / `warmRender()` под экраном загрузки.
- **Лимит FPS ЕСТЬ** (в типах 2.14.3, в доках пока нет): `device.setFrameRate(30)` (0 = без лимита;
  тик игры тоже 30 Гц), `device.setVsync(bool)` (desktop), `device.displayRefreshRate`. Проверено на
  desktop: лог `[desktop] frame rate cap: 30 fps`. Подробно про устройство — skill `lecodes-device`.
- Замер: `device.statsOverlay = true` на телефоне (`74 fps 64% even cpu 1.0`); на Маке —
  `CREATOR_PERF=1` (`[perf] … gpu 0.7 ms … visible 6/6`), `lecodes desktop run --perf`,
  `CREATOR_LOD_STATS=1`. Профили low/high — в `reference/procedural-world.md`.

## 5. Грабли 3D, которых нет в Pitfalls доков (симптом → причина → решение)

- `tsc`: «Cannot redeclare block-scoped variable 't' / 'Spin' / 'scene'» → `t`, `Spin`, `LookAt`, `MoveTo`…
  — глобалы SDK, а второй `.ts` без import/export делит с `main.ts` глобальную область → другие имена / `export {}`.
- `Geometry.cylinder({height})` не компилируется → высоты нет (радиусы, `edges`, `smooth`) → `scale: [1, h, 1]`.
- Белое пятно на полу → блик солнца на гладком `Material.lit` → земле `roughness: 0.9–1`.
- Доки: «направление солнца — только при создании» → в 2.14.3 `sun.direction = […]` живой, тени
  поворачиваются (проверено) → время суток без пересоздания солнца. `sun.intensity`/`color` тоже живые;
  `shadowsQuality/Distance` — только при создании (`Light.lastSun` → пересоздать).
- Скелет схлопнулся в точку при навешивании IK → у Animator ещё не было клипа → сначала `anim.playLoop(…)`.
- Trigger не видит игрока → `CharacterController` не тело и не шлёт `enter/exit` → триггер ловит
  `Physics`-тела (ветка, камень); игрока — по дистанции или кинематическим телом.
- Швы между кусками террейна → высоты брать от МИРОВЫХ координат: `heights: (x, z) => f(x0 + x, z0 + z)`.
- Timeline «ничего не делает» → не вызван `play()`; `scale: [1, 1.2, 1]` — один вектор, кадры — `[[…],[…]]`;
  трек двигает трансформ напрямую — не анимировать физическое тело; для паузы с игрой — `clock: 'game'`.
- Глобальный `ibl.ktx` в проекте освещает ВСЕ сцены → своей сцене `ibl: asset(…)`; KTX не того формата роняет хост.
- «Вода» с тенями и рядом точек, а море не видно → `Geometry.plane()` смотрит по +Z (вертикальная полоса,
  `scale: [900, 1, 900]` = 900 × 1 м стоймя) → пол/море: `Geometry.plane({ normal: [0, 1, 0] })`.
- Плавный переход цвета без своего `.mat` (цвет вершин `Material.lit` не читает) → текстура
  `Texture.fromPixels` + UV в `Material.lit({ map })`; **v = 0 — последний ряд данных** (desktop): ряд
  данных j ↔ `v = 1 − (j + 0.5) / H`, иначе каждый кусок зеркален и на стыках швы. Переиспользовать —
  `tex.update(…)` (у Texture/Material нет destroy). Проверено 2026-11-26, desktop 2.2.8.
