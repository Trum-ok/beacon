# Сторонние ассеты и лицензии

Реестр прав на всё стороннее в проекте (требование регламента). Правило: добавил, заменил или
удалил сторонний файл → в том же коммите поправил строку здесь. Своё (сгенерированное кодом,
нарисованное командой) не вносится, но можно отметить в конце.

Ссылка — на страницу конкретного ассета или пака (не на главную сайта). Лицензия — точное название
(CC0 1.0, CC BY 4.0, Mixamo / Adobe Terms…). Для CC BY автор обязателен, и его же показываем в титрах.
Файл лицензии из архива лежит рядом с исходником: `_raw/<пак>/License.txt`.

## Модели и анимации

Все модели — из одного пака: **Low-Poly Harbour & Fishing Dock Kit v1.0** (29 моделей, 7 439
треугольников, одна текстура-палитра 64×64 на всё). Архив `harbour_kit_v1.zip` (11 МБ) — кнопка
Download на странице пака; в проект взяты GLB из папки `GLB/` как есть, файл лицензии —
`_raw/harbour-kit/LICENSE.txt`. Масштаб — реальные метры, Y вверх, опора у плавучего — на ватерлинии.
Перекраска (если понадобится) — в коде, через палитру `CBP_Palette` (каждая грань в центре своей клетки).

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/models/lighthouse.glb` (Lighthouse, фонарная комната с рамой и стеклом) | https://leftitrunning.itch.io/low-poly-harbour-fishing-dock-kit | Code-Built Props (Left It Running) | CC0 1.0 | переименован, без изменений |
| `assets/models/rock_cluster.glb` (Rock_Cluster) | то же | то же | CC0 1.0 | то же |
| `assets/models/fishing_boat.glb` (Fishing_Boat) | то же | то же | CC0 1.0 | то же |
| `assets/models/rowboat.glb`, `assets/models/oar.glb` (Rowboat, Oar — шлюпка) | то же | то же | CC0 1.0 | то же |
| `assets/models/dock_straight.glb`, `dock_end.glb`, `dock_piling.glb` (молы / причал) | то же | то же | CC0 1.0 | то же |
| `assets/models/quay_wall_straight.glb` (Quay_Wall_Straight — каменный мол) | то же | то же | CC0 1.0 | то же |
| `assets/models/buoy_channel.glb`, `buoy_mooring.glb`, `lamp_post.glb`, `bollard.glb` (огни и буи гавани) | то же | то же | CC0 1.0 | то же |

## Небо и текстуры

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|

## Звук

Сборка звуков — `bash _raw/audio/build-audio.sh`, выборочно — `ONLY="beach" bash …` / `ONLY="sfx" bash …`
(исходники — `_raw/audio/*_src.*`, в git не идут: скачать по ссылкам ниже). Без исходника звук собирается
процедурной заглушкой. Звуки событий (`sfx`) синтезирует `_raw/audio/gen_sfx.py` — строки в «Своё».

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/audio/beach.wav` | https://freesound.org/people/amholma/sounds/376795/ «Gentle Waves – Quiet Beach» | amholma | CC0 1.0 | **файл кладёт пользователь** (`_raw/audio/beach_src.wav`); моно, loudnorm −20 LUFS (linear), кроссфейд-цикл 40 с из 0:10–0:54, WAV 32 кГц |

## Шрифты, иконки, прочее

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/fonts/nunito-*.ttf` (400, 600, 700, 800) | https://fonts.google.com/specimen/Nunito | Vernon Adams, Cyreal, Jacques Le Bailly | SIL OFL 1.1 | подтянуты `font()` при компиляции (`fonts.lock.json`, `FONT-NOTICES.md`) |
| `assets/fonts/comfortaa-*.ttf` (400, 700) | https://fonts.google.com/specimen/Comfortaa | Johan Aakerlund | SIL OFL 1.1 | то же |
| `assets/fonts/lora-*.ttf` (700, 700 italic) | https://fonts.google.com/specimen/Lora | Cyreal | SIL OFL 1.1 | то же |

## Своё

| Файл в проекте | Источник | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/audio/horn-near.mp3`, `horn-far.mp3`, `horn-warn.mp3` (гудки) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` (python3, стандартная библиотека) | автор проекта | собственное | MP3 моно 22 кГц 64k (`build-audio.sh`, блок sfx) |
| `assets/audio/bell.mp3`, `wreck.mp3`, `thunder.mp3`, `gulls.mp3` (колокол, крушение, гром, чайки) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/wipe.mp3`, `drip.mp3` (протирка стекла, капли по стеклу) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/ratchet.mp3`, `click.mp3` (рукоять, лампа) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/flash.mp3`, `signal.mp3` (вспышка фонаря, сигнал корабля) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/wind.wav`, `rain.wav` (петли ветра и дождя) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | WAV моно 22 кГц, петли 8 и 6 с с кроссфейдом |
