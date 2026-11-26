# scene — тропа, биомы, свет, герой, камера, частицы

Импортирует только `core/` и `scene/`. Системы подключает `src/boot.ts`: Trail → Hero → Campfire →
(Look из `device/`) → CameraRig → Sky.

- `world.ts` — `createWorld()` (небо, солнце, туман, тонмаппинг), system `Sky` — атмосфера биома за
  героем, пишет signal `biome` (`[evt] biome <id> d=<км>`); вечер в лагере — `dusk` (`[evt] dusk on|off`),
  костёр светит по `dusk.w`; `VIEW_FAR`.
- `trail.ts` — system `Trail` (куски впереди/сзади героя); реэкспорт из `path.ts`: `trailPoint` /
  `trailDirection(d)`, `groundHeight(x, z)`, `trailOffset`, `progressAt`, `onOriginShift`, `TRAIL_WIDTH`,
  `SEA_LEVEL`. Плавающий центр мира: перенос раз в 4 км — кто хранит координаты сцены между кадрами,
  подписывается на `onOriginShift`. Отладка: F7 — к следующему стыку биомов; F8 — замер сборки кусков
  (ниже).
- `path.ts` — математика тропы и рельефа от сида (`pathFor`, `toScene` / `fromScene`, `maybeRebase`).
- `chunk.ts` — один кусок (`buildChunk`, `scatter`, `CHUNK`).
- `flora.ts` — растительность по биомам (`FLORA`, `floraMesh`).
- `biome.ts` — профили пляж → джунгли → луга (`BEACH` / `JUNGLE` / `MEADOW`, `BIOMES`), участки 2–6 км
  от сида по продвижению s; `blendAt(seed, s)` — пара + вес на стыке `BLEND` = 500 м (рельеф, земля,
  флора, небо смешиваются по нему; море — только у пляжа); `nextBoundary`, `weightOf`, `mixColor`,
  `atmosphereOf`.
- `geo.ts` / `materials.ts` / `noise.ts` — low-poly меши (`MeshBuilder`, `flatGeometry`), материалы по
  цвету (`litColor`), шум с сидом (`noise2`, `rng`, `smooth`, `lerp`).
- `hero.ts` — system `Hero`: пишет `distance` только на тропе; отдаёт `position` / `heading` / `pace` /
  `sitting` камере; на привале отходит к костру и садится (`bus "sit"`, `[evt] hero sit|stand|back n=…`),
  зажигает и гасит костёр. `WALK_SPEED`.
- `camp.ts` — system `Campfire`: костёр из примитивов, огонь и искры частицами — прямо в сцене, не
  детьми узла (так не рисуются), свет; `campSpot(d)` — место привала со стороны дюн,
  `campfirePosition()` → `campFocus`. Привал (#38): ставит `fireHit` (через 0,9 с после «сел»), ловит `bus "toss"` → ветка
  из-под пальца (физика) → `bus "flare"`, герой отшатывается (на частые ветки не дёргается — держится
  отклонённым); ветка тлеет и оседает в угли, лишняя (> 6) подгоняет самую старую.
- `camera.ts` — system `CameraRig` — режиссёр: смена планов, облёт, поворот взгляда по `look`, лог
  `[evt] shot …`; вне хода пишет `heroHead` — макушку героя на экране (для пузыря мысли).
- `shots.ts` — планы `WALK_SHOTS` (`BEHIND` / `SIDE` / `FRONT` / `HIGH`), `START`, `CAMP` (герой с костром
  в центре кадра), `FINISH` (лагерь: тот же ракурс, пара слева, справа — карточка итога);
  `campFocus.get` — точка фокуса привала.

Тесты: `trail` — детерминизм тропы и флоры от сида; `camera` — смена планов (`[evt] shot …`); `camp` —
костёр, герой отходит / садится / встаёт, путь стоит, разворот на полпути (`hero sit n=2`: номер привала —
логи копятся за весь кейс); `camp-x60` — привал на ×60; `biomes` — F7 к стыку, ×60 → `[evt] biome jungle`,
привал, ещё стык → `meadow`; `chunk-perf` — F8 включает замер, F7 к стыку, строки `[evt] chunk build …`
(`blend=1 first=jungle`).

## Замер сборки куска (#45)

Выключен по умолчанию: без него в логах ничего нового. Включается вместе с `device.statsOverlay`
(строка fps хоста поверх кадра); лог `[evt] debug perf on|off`.

- **desktop** — F8 (повтор выключает). В сценарии: `{ "key": "F8", "ms": 16 }`, к стыку — F7:
  `CREATOR_PERF=1 lecodes render --desktop --width 844 --height 390 --frames 1 --script tests/chunk-perf.flow.json --logs`
  (`CREATOR_PERF=1` — это строки хоста `[perf]` раз в секунду, приложение про него не знает; строки куска
  включает F8).
- **телефон** — клавиш нет: `PERF_AT_START = true` в `trail.ts` (одно место), тогда замер идёт с первого
  куска. Логи телефона видны только через `lecodes dev` (QR в приложении LeCodes, телефон и Мак в одной
  сети): `console.log` устройства стримится в терминал `dev`, правка константы подхватывается hot reload.
  В опубликованной сборке (le.codes/qr) логов не видно. Android по USB — `lecodes dev --android` (нужен adb).
  `lecodes dev … 2>&1 | tee chunk.log`, потом `grep "chunk " chunk.log`.

Строка на каждый построенный кусок (мс, один знак):

```
[evt] chunk build i=93 ms=18.0 ground=1.0 tex=12.0 skin=0.0 mesh=0.0 flora=5.0 meshes=16 inst=109 add=0.0 destroy=0.0 gone=0 blend=1 first=jungle frame=93
```

| поле | что |
|---|---|
| `i` | номер куска |
| `ms` | весь `buildChunk` + `scene.add` (без `destroy`) |
| `ground` | вершины сетки земли + `flatGeometry` |
| `tex` | пиксели текстуры земли (на стыке — цвета двух биомов на тексель) |
| `skin` | `groundSkin`: `tex.update` из пула или `Texture.fromPixels` + `Material.lit` |
| `mesh` | `Mesh.from` земли |
| `flora` | `plant` по всем видам: расстановка, `floraMesh`, InstancedMesh, заслонки |
| `meshes` / `inst` | сколько InstancedMesh в куске и экземпляров в них (headless: `inst=0`) |
| `add` | `scene.add(node)` |
| `destroy` / `gone` | уничтожение кусков позади в этом же кадре (в строке первого куска кадра) и сколько их |
| `blend` | 1 — кусок на стыке биомов |
| `first` | биомы, у которых в куске впервые за запуск сажается вид флоры (меш строится, кэш пуст), или `-` |
| `frame` | `Time.frame`: строки одного кадра — одно и то же число |

Кадр, где куски только уничтожались: `[evt] chunk drop i=<номера> ms=… frame=…`. Часы: в headless
`performance.now` (доли мс), на desktop и телефоне его нет — `Date.now`, шаг 1 мс (числа — целые `.0`;
отдельный этап < 1 мс читается как 0.0 или 1.0, сумма `ms` точнее).
