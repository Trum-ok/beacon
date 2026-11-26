# scene — тропа, биомы, свет, герой, камера, частицы

Импортирует только `core/` и `scene/`. Системы подключает `src/boot.ts`: Trail → Hero → Campfire →
(Look из `device/`) → CameraRig → Sky.

- `world.ts` — `createWorld()` (небо, солнце, туман, тонмаппинг), system `Sky` — атмосфера биома за
  героем, пишет signal `biome` (`[evt] biome <id> d=<км>`); вечер в лагере — `dusk` (`[evt] dusk on|off`),
  костёр светит по `dusk.w`; `VIEW_FAR`.
- `trail.ts` — system `Trail` (куски впереди/сзади героя); реэкспорт из `path.ts`: `trailPoint` /
  `trailDirection(d)`, `groundHeight(x, z)`, `trailOffset`, `progressAt`, `onOriginShift`, `TRAIL_WIDTH`,
  `SEA_LEVEL`. Плавающий центр мира: перенос раз в 4 км — кто хранит координаты сцены между кадрами,
  подписывается на `onOriginShift`. Отладка: F7 — к следующему стыку биомов.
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
привал, ещё стык → `meadow`.
