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
| `assets/hero/hero.glb` | https://www.mixamo.com — персонаж «…» | Adobe Mixamo | Mixamo (Adobe), royalty-free | FBX → GLB, 9 клипов слиты, `doctor --fix --max-size 1024` |
| `assets/hero/hero.glb` (клипы idle, walk, sit_down, get_up, look_around, crouch, drink, warm_hands, stretch) | https://www.mixamo.com | Adobe Mixamo | Mixamo (Adobe), royalty-free | Without Skin, 30 fps, переименованы по файлу |
| `assets/props/tree.glb` | https://kenney.nl/assets/… | Kenney | CC0 1.0 | `doctor --fix --max-size 512` |
| `assets/props/rock.glb` | https://quaternius.com/packs/… | Quaternius | CC0 1.0 | FBX → GLB |
| `assets/props/tent.glb` | https://poly.pizza/m/… | <автор> | CC BY 4.0 | масштаб ×0.01, перекрашен в коде |

## Небо и текстуры

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/env/sky.ktx`, `assets/env/ibl.ktx` | https://polyhaven.com/a/… | <автор> | CC0 1.0 | `assets sky --size 256 --ibl-size 128` |
| `assets/terrain/grass.*` | https://ambientcg.com/view?id=… | ambientCG | CC0 1.0 | `terrain-pack --size 1024` |

## Звук

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|
| `assets/sfx/forest_ambient.mp3` | https://freesound.org/s/… | <ник> | CC0 1.0 | обрезка, loudnorm, MP3 128k |
| `assets/sfx/step1.wav` | https://freesound.org/s/… | <ник> | CC BY 4.0 | вырезан фрагмент 0.4 с, моно |

## Шрифты, иконки, прочее

| Файл в проекте | Источник (ссылка) | Автор | Лицензия | Изменения |
|---|---|---|---|---|

## Своё

Код, процедурная геометрия, звуки/картинки, сделанные командой: …
