# Сторонние ассеты и лицензии

Реестр прав на всё стороннее в проекте (требование регламента). Правило: добавил, заменил или
удалил сторонний файл → в том же коммите поправил строку здесь. Своё (сгенерированное кодом,
нарисованное командой) не вносится, но можно отметить в конце.

Ссылка — на страницу конкретного ассета или пака (не на главную сайта). Лицензия — точное название
(CC0 1.0, CC BY 4.0, Mixamo / Adobe Terms…). Для CC BY автор обязателен, и его же показываем в титрах.
Файл лицензии из архива лежит рядом с исходником: `_raw/<пак>/License.txt`.

## Модели и анимации

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|

## Небо и текстуры

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|

## Звук

Сборка всех звуков — `bash _raw/audio/build-audio.sh`, выборочно — `ONLY="beach jungle" bash …`
(исходники — `_raw/audio/*_src.*`, в git не идут: скачать по ссылкам ниже). Без исходника пляж и
костёр собираются процедурной заглушкой — поэтому без исходников запускать только с `ONLY=`.

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/audio/beach.wav` | https://freesound.org/people/amholma/sounds/376795/ «Gentle Waves – Quiet Beach» | amholma | CC0 1.0 | **файл кладёт пользователь** (`_raw/audio/beach_src.wav`); моно, loudnorm −20 LUFS (linear), кроссфейд-цикл 40 с из 0:10–0:54, WAV 32 кГц |
| `assets/audio/campfire.wav` | https://freesound.org/people/soundofsong/sounds/650574/ «fire crackling loop» | soundofsong | CC0 1.0 | **файл кладёт пользователь** (`_raw/audio/campfire_src.wav`); моно, loudnorm −20 LUFS (linear), без обрезки (уже цикл), WAV 44.1 кГц |
| `assets/audio/jungle.wav` | https://freesound.org/people/seventhsamurai/sounds/644886/ «Jungle ambience. Nagarhole Wildlife Sanctuary» | seventhsamurai | CC0 1.0 | **файл кладёт пользователь** (`_raw/audio/jungle_src.wav`); моно, loudnorm −20 LUFS (linear), кроссфейд-цикл 40 с из 0:04–0:48, WAV 32 кГц (#37) |
| `assets/audio/meadow.wav` (основа) | https://freesound.org/people/TRP/sounds/576367/ «Field, meadow, insects, crickets, summer day, NOTL, 10» | TRP | CC0 1.0 | **файл кладёт пользователь** (`_raw/audio/meadow_src.mp3`); моно, смешан с ветром ниже, loudnorm −20 LUFS (linear), кроссфейд-цикл 45 с из 0:06–0:55, WAV 32 кГц (#37) |
| `assets/audio/meadow.wav` (слой ветра, −9 дБ) | https://bigsoundbank.com/wind-in-tall-grass-s0908.html «Wind in Tall Grass» (0908) | Joseph Sardin (BigSoundBank) | CC0 1.0 | `_raw/audio/wind_src.ogg`; моно, подмешан под основу луга (#37) |

Запасной костёр (если основной не подойдёт): https://freesound.org/people/Defaultv/sounds/536935/ —
Defaultv, CC0 1.0; не цикл → кроссфейд-цикл (вариант в `_raw/audio/build-audio.sh`).

## Шрифты, иконки, прочее

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/fonts/nunito-*.ttf` (400, 600, 700, 800) | https://fonts.google.com/specimen/Nunito | Vernon Adams, Cyreal, Jacques Le Bailly | SIL OFL 1.1 | подтянуты `font()` при компиляции (`fonts.lock.json`, `FONT-NOTICES.md`) |
| `assets/fonts/comfortaa-*.ttf` (400, 700) | https://fonts.google.com/specimen/Comfortaa | Johan Aakerlund | SIL OFL 1.1 | то же |
| иконки footprints, flame, tent (`assetIcon`) | https://lucide.dev | Lucide Contributors | ISC | — |

## Своё

- `assets/audio/crackle.wav` — треск ветки в огне (#38): «вух» бурым шумом + редеющие щелчки, 1.6 с,
  процедурно через ffmpeg в `_raw/audio/build-audio.sh` (своё, без исходников).
- `assets/video/awake.mp4` — keep-awake: 64×64, тёмная заливка, 10 с при 5 fps, без звука, H.264 baseline
  (~2 КБ), ffmpeg `color` → `src/device/awake.ts`.
