---
name: lecodes-assets
description: Файлы ассетов LeCodes: FBX/Mixamo → GLB (`lecodes assets convert/probe/doctor/retarget`), CC0-паки и перекраска, небо из HDR (`assets sky`), слои террейна, звуковые файлы (MP3/WAV/OGG, ffmpeg), вес, `.lecodesignore`, лицензии и ASSETS.md. Когда в проект приходит или меняется файл модели, анимации, текстуры, неба или звука. Код сцены — lecodes-3d.
---

# LeCodes: ассеты — от скачанного файла до `asset()`

Сверено 2026-11-24 (lecodes-cli 2.14.3) с `lecodes assets <cmd> --help` (авторитет по флагам),
README пакета (`~/.lecodes/peers/node_modules/lecodes-assets/README.md`) и
`docs/api/cookbook/ai-generated-assets.md`. **Всё проверено на этой машине** (в песочнице, на
сгенерированных локально GLB/FBX — настоящих Mixamo/Kenney-файлов не было), **кроме помеченного (док.)**.
Чего нет на машине (KTX-Software, ffmpeg без libvorbis) — «Окружение» в skill `lecodes`.
Рядом: `reference/commands.md` — все подкоманды и флаги; `reference/ASSETS.md` — шаблон реестра
лицензий; `reference/build-assets.sh` — шаблон скрипта конвейера (все команды ниже, рецепты ffmpeg).
Код сцены (Model/Animator, свет, террейн и foliage в коде, проверка 3D-кадра) → skill `lecodes-3d`;
звук по платформам → `lecodes-device`; flow-тесты → `lecodes-flow-tests`.

## Раскладка проекта

```
_raw/<источник>/…        скачанное как есть (FBX, паки, HDR, WAV, License.txt); `_*` НЕ пушится в LeCodes
_raw/build-assets.sh     ВСЕ команды конвейера: пересобрать ассеты = один запуск
assets/<имя>/<имя>.glb   готовое, прошло doctor — только на это смотрит asset()
assets/env/ assets/terrain/ assets/sfx/
ASSETS.md                реестр прав: строка на каждый сторонний файл
```

В «Маяке»: модели — `assets/models/*.glb`, звук — `assets/audio/` (сборка — `_raw/audio/build-audio.sh`,
синтез — `_raw/audio/gen_sfx.py`), шрифты — `assets/fonts/`, исходники пака — `_raw/harbour-kit/`.

Игра грузит только файлы с `✅ VALID` от doctor; исходники не кладутся в `assets/`; путь в
`asset('./…')` — литерал, нет файла = ошибка сборки (`asset not found: ./x.glb (main.ts:3)`) →
сначала собрать GLB, потом писать код.

## 1. Mixamo-герой + клипы → один GLB

`convert --clips` переносит клипы **по имени кости** — только тот же скелет (персонаж, зариженный в
Mixamo, + Mixamo-анимации). Скачивание (из практики Mixamo, не из доков LeCodes): персонаж — FBX
Binary, With Skin, T-pose; каждая анимация — FBX Binary, **Without Skin**, 30 fps; ходьба — «In Place»,
если движение задаёт код. Файл = имя клипа (`idle.fbx`, `sit_down.fbx`…): стек Mixamo называется
`mixamo.com`, и тогда берётся имя файла.

Конвейер (команды — блок «Герой» в `reference/build-assets.sh`, не проверен на настоящем FBX):
`probe` FBX (кости, клипы, world size — человек ~1.7–1.8 м) → `convert hero.fbx --clips clips/*.fbx
--drop-model-clips --fix --fix-metallic --max-size 1024 -o assets/hero/hero.glb` → `doctor` (без
флагов — только отчёт) → `probe` GLB (клипы + root motion) → `probe … --filmstrip _raw/strip.png
--clip walk --frames 6 --bones`.

- `--filmstrip` — CPU-скиннинг в PNG без GPU: «клип играет, не лежит»; смотреть Read. Кадр в
  движке — `render --desktop` (skill `lecodes-3d`).
- Дописать клип: `convert assets/hero/hero.glb --clips wave.fbx -o assets/hero/hero.glb` — старые
  клипы остаются, запись поверх входа работает. `mixamorig:` / `mixamorig2:` связываются
  (сравнивается имя после последнего `:`).
- GLB на клип (ленивая загрузка): `convert walk.fbx -o assets/hero/clips/walk.glb` →
  `hero.anim.addClip('walk', await AnimationClip.load(asset('./assets/hero/clips/walk.glb')))`.
  Для 9 клипов один GLB проще.
- В коде (док.): `const hero = await Model.load(asset('./assets/hero/hero.glb'))` (в async-функции),
  `hero.anim.playLoop('idle')`, `await hero.anim.play('drink')`; имена — из `probe`, неизвестное только
  warning. Бленды, root motion, IK → `lecodes-3d`.
- **Свой риг у героя** (Quaternius и т.п.) + Mixamo-клипы → `retarget`, не `--clips` (док.; на
  настоящем гуманоиде не проверено): `lecodes assets avatar assets/hero/hero.glb` (читается ли как
  гуманоид), затем `lecodes assets retarget assets/hero/hero.glb --from _raw/mixamo/clips/walk.fbx
  --map auto --clip-names walk -o assets/hero/hero.glb` по клипу за вызов.

## 2. Статичные CC0-паки (low-poly)

Команды — циклы Kenney (`doctor --fix --fix-metallic --max-size 512 -o …`) и Quaternius (`convert`) в
`reference/build-assets.sh`; файл «много вариантов» — `convert --list-nodes 2`, затем `--split
assets/props/` (GLB на узел, опора на Y=0); `doctor --merge` → 1 draw call (`reference/commands.md`).

- Масштаб правится только флагом (док.). Кит — ОДИН `--scale N` на весь пак (`--scale-to` на каждый
  файл ломает пропорции); `--scale-to M` — для одиночки. Ориентиры: костёр ~0.8 м, палатка ~2, ель 6–12.
- Чёрный материал → `--fix-metallic`; «вдвое светлее, плоско» → `--fix-emissive`; плоская
  стилизация без света → `--unlit`. Doctor сам называет эти случаи.
- Без KTX2 low-poly с палитрой 256² живёт; `--max-size` уже ужимает (PNG без альфы → JPEG).
- Перекраска — в коде (команды CLI нет). Часть модели:
  `model.traverse(n => { if (n.name === 'Leaves') n.setMaterial(Material.lit({ color: '#5b7f3a' })) })`
  — заменяет glTF-материал целиком, и на скиннутой части. Кит с общей текстурой-палитрой
  (смотреть `probe` → textures): перекрасить PNG и подставить
  `Material.lit({ map: await Texture.load(asset('./assets/palette/trail.png')) })` — UV те же, цвет
  меняется у всего кита; `color` рядом с `map` тонирует. В scene-файле (док.) — `materials: { 0: … }`
  на пути части (`docs/api/3d/scene-files.md`).

## 3. Небо, террейн, звук

**Небо** из equirect HDR/EXR (Poly Haven, CC0): `lecodes assets sky _raw/hdri/meadow_2k.hdr --size 256
--ibl-size 128 --no-sun -o assets/env` → `sky.ktx` (резкий, для `skybox`) + `ibl.ktx` (свет) — не
взаимозаменяемы. Печатает солнце и `environmentIntensity` — перенести в сцену:
`new Scene({ skybox: { texture: asset('./assets/env/sky.ktx') }, ibl: asset('./assets/env/ibl.ktx') })`.
`--no-sun` — когда в сцене свой `Light.sun()`. Вес по `--size`/`--ibl-size` — `reference/commands.md`.

**Террейн** (≤ 4 слоя; ambientCG, Poly Haven — CC0): `lecodes assets terrain-pack _raw/tex/grass.png
_raw/tex/rock.png --size 1024 --png -o assets/terrain` (`--png`, пока нет KTX-Software) → слои +
`normals01/23`; нормаль берётся по имени `grass_normal.png`. Напечатанный фрагмент `layers`
— с путями от папки вывода, переписать в `./assets/terrain/…`.

**Звук.** `AudioPlayer` (музыка, эмбиент, UI) — MP3 и WAV, desktop декодирует только их (док.; OGG
через него молчит). `Sound` (игровой микшер; `audio.supported` только desktop/iOS) — WAV, MP3, OGG
Vorbis (OGG проверен на desktop); держит клип в памяти (192 КБ/с моно, док.) → длинное — через
AudioPlayer. Эмбиент/костёр — MP3 128k stereo (`-af loudnorm`), шаги — короткие WAV моно 44.1k,
2–3 варианта. Рецепты — в `reference/build-assets.sh`. Платформы, фон, iOS-переключатель → `lecodes-device`.

## 4. Лицензии: ASSETS.md

Регламент: права на всё стороннее. **Добавил/заменил сторонний файл → в том же коммите строка в
`ASSETS.md`**: файл, ссылка на конкретный ассет, автор, лицензия, изменения. Шаблон —
`reference/ASSETS.md` → в корень проекта.
- Лицензия — у КАЖДОГО ассета (по условиям источников, не проверялось): Kenney, Quaternius — CC0 на пак
  (License.txt в архиве → в `_raw/<пак>/`); Poly Pizza — у каждой модели своя (CC0 или CC-BY → автор
  обязателен, и в титры); Mixamo — не CC0, бесплатное использование по условиям Adobe, сами файлы не
  раздавать; freesound — по звуку (CC0 / CC-BY; NC не брать); Poly Haven, ambientCG — CC0. Не нашёл
  лицензию — не использовать.

## 5. Вес и что уходит в LeCodes

- Бандл `lecodes compile` бинарники не содержит — `asset()` это ссылка (2 МБ ассетов → бандл 0.5 МБ).
  Вес ассетов — `du -sh assets/*`.
- (док.) `lecodes push` шлёт файлы проекта, бинарники — по умолчанию. Не уходят `_*`, `node_modules`,
  `*.log`, `.artifacts` (встроено) + шаблоны `.lecodesignore`. Уже запушенный файл остаётся
  отслеживаемым и после ignore → `_raw/` завести до первого push.
- Вес — это текстуры (4K RGBA = 64 МБ VRAM, док.) → `--max-size 1024` (512 мелочь) + KTX2; звук — MP3,
  а не длинные WAV.
- git: `_raw/` коммитить, пока небольшой; большие паки — в `.gitignore`, ссылка и команда сборки
  остаются в ASSETS.md и `_raw/build-assets.sh`.

## 6. Грабли (симптом → причина → решение)

Ошибки входа/флагов (`--clips` с GLB, `--fix-scale` → футы, пакетный doctor → `*.fixed.glb`,
`--normals -`, exit 2 без KTX-Software) — в таблицах `reference/commands.md`.
- Клипы зовутся не так → общий стек `mixamo.com` заменяется именем файла; или `--clip-names`.
- `--drop-model-clips` с GLB-моделью не убрал её клип `mixamo.com` (с FBX-моделью не проверено) →
  безвреден, просто не играть.
- Модель невидима / на весь экран → масштаб (`probe` world size); не умножать `model.scale` поверх (док.).
- Герой идёт спиной вперёд → вперёд у узла −Z, модель смотрит в +Z → родительский узел, повёрнутый
  на 180° (док.).
- Ходьба уезжает от узла → клип Mixamo не «In Place» → In Place или `anim.rootMotion = true` (док.).
- `foliage: true` на дереве с вершинными цветами — цвета пропали → tier читает `COLOR_0` как данные
  (AO/ветер) → такое дерево грузить без `foliage`.
- После `addClip('walk2', clip)` в `anim.clips` видно `walk` → `clip.name` — имя из файла; играть по
  имени из `addClip`.
- Нативный хост упал на загрузке → в `Model.load` не glTF (HTML-ошибка, битый файл) или `ibl` не KTX1
  cubemap: хост не отклоняет, а падает → только `✅ VALID` из doctor и `ibl.ktx` из `sky` (док.).
- (Дописывать на репетициях: симптом → причина → решение.)
