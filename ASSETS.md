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

Сборка звуков — `bash _raw/audio/build-audio.sh`, выборочно — `ONLY="beach" bash …` / `ONLY="sfx live" bash …` / `ONLY="music" bash …`
(исходники — `_raw/audio/*_src.*`, в git не идут: скачать по ссылкам ниже). Без исходника звук собирается
процедурной заглушкой. Звуки событий (`sfx`) синтезирует `_raw/audio/gen_sfx.py` — строки в «Своё».

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/audio/beach.wav` | https://freesound.org/people/amholma/sounds/376795/ «Gentle Waves – Quiet Beach» | amholma | CC0 1.0 | **файл кладёт пользователь** (`_raw/audio/beach_src.wav`); моно, loudnorm −20 LUFS (linear), кроссфейд-цикл 42,25 с из 0:43–1:31 (6 с кроссфейд, точки — по огибающей), WAV 32 кГц |
| `assets/audio/theme.mp3` (тема: вступление, рассвет) | https://incompetech.com/music/royalty-free/mp3-royaltyfree/Gymnopedie%20No%201.mp3 «Gymnopedie No 1» (музыка — Erik Satie, общественное достояние) | Kevin MacLeod (incompetech.com) | CC BY 4.0 — атрибуция: «Gymnopedie No 1 — Kevin MacLeod (incompetech.com), CC BY 4.0» (в приложении подписи нет — в описании LeStore и здесь) | `_raw/audio/theme_src.mp3`; моно, loudnorm −20 LUFS, MP3 44,1 кГц 96k (`build-audio.sh`, блок music) |
| `assets/audio/bell.mp3` (`_raw/audio/bell_src.wav`) | https://freesound.org/people/Sojan/sounds/353233/ «Ship Bell Single Ring» | Sojan | CC0 1.0 | **файл кладёт пользователь**; удар + второй тише через 0,45 с, до 3 с, −18 LUFS, MP3 моно 22 кГц 64k (блок live) |
| `assets/audio/thunder.mp3` (`_raw/audio/thunder_src.ogg`) | https://freesound.org/people/xUMR/sounds/486557/ «thunder.rumble.ogg» | xUMR | CC0 1.0 | **файл кладёт пользователь**; основной раскат 5,3–11,8 с, фейд 1,5 с, то же |
| `assets/audio/horn-near.mp3` (`_raw/audio/horn_src.mp3`) | https://freesound.org/people/schaarsen/sounds/69663/ «sfx nebelhorn.mp3» | schaarsen | CC0 1.0 | **файл кладёт пользователь**; один гудок: 0,4–2,8 с, фейд 0,7 с, то же |
| `assets/audio/horn-far.mp3` (`_raw/audio/hornfar_src.m4a`) | https://freesound.org/people/coalcon/sounds/636075/ «Ship Horn - Fog Horn - Cruise Ship Grand Princess» | coalcon | CC0 1.0 | **файл кладёт пользователь**; 5,4 с, lowpass 2,2 кГц («вдали»), то же |
| `assets/audio/wreck.mp3` (`_raw/audio/wreck_src.wav`) | https://freesound.org/people/Kodack/sounds/257752/ «Wooden Ship Break» | Kodack | CC0 1.0 | **файл кладёт пользователь**; 3 с, фейд 0,5 с, то же |

## Шрифты, иконки, прочее

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/fonts/yanone-*.ttf` (300, 400, 500, 700) | https://fonts.google.com/specimen/Yanone+Kaffeesatz (статические начертания через Google Fonts API, fonts.gstatic.com) | Jan Gerner (Yanone) | SIL OFL 1.1 | без изменений; подключены `font("./…")` в `src/ui/theme.ts`, уведомление — `FONT-NOTICES.md` |
| иконки `assetIcon("tabler:…")` | https://tabler.io/icons (реестр LeCodes) | Paweł Kuna | MIT | встраиваются при компиляции |

## Своё

| Файл в проекте | Источник | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/audio/horn-warn.mp3` (тревожный гудок; `horn-near`, `horn-far` — без живых записей) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` (python3, стандартная библиотека) | автор проекта | собственное | MP3 моно 22 кГц 64k (`build-audio.sh`, блок sfx) |
| `assets/audio/bell.mp3`, `wreck.mp3`, `thunder.mp3`, `gulls.mp3` (чайки; колокол, крушение, гром — только без живых записей выше) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/wipe.mp3`, `drip.mp3`, `page.mp3` (протирка стекла, капли по стеклу, лист бумаги) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/ratchet.mp3`, `click.mp3` (рукоять, лампа) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/flash.mp3`, `signal.mp3` (вспышка фонаря, сигнал корабля) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | то же |
| `assets/audio/storm.mp3` (тревожный слой шторма), `theme.mp3` — только без `theme_src` | сгенерировано процедурно, `_raw/audio/gen_sfx.py` (дрон ля; шкатулка) | автор проекта | собственное | MP3 моно 44,1 кГц 96k (блок music) |
| `assets/audio/wind.wav`, `rain.wav` (петли ветра и дождя) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | WAV моно 22 кГц, петли 8 и 6 с с кроссфейдом |
| `assets/audio/gull.mp3` (одиночный крик чайки в луче) | сгенерировано процедурно, `_raw/audio/gen_sfx.py` | автор проекта | собственное | MP3 моно 22 кГц 64k (блок sfx) |
| `assets/shaders/water.mat` (шейдер воды) | написан для проекта | автор проекта | MIT (как код) | — |
| `assets/shaders/beam.mat` (шейдер луча маяка) | написан для проекта | автор проекта | MIT (как код) | — |
| `store/icon.svg`, `store/icon-1024.png` (иконка приложения) | нарисована для проекта | автор проекта | собственное | PNG — экспорт SVG |
| `docs/img/*.png` (кадры для README) | кадры самой игры, `lecodes render --desktop` | автор проекта | собственное | — |
