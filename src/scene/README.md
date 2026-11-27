# scene — 3D-сцена залива

Импортирует только `core/` и `scene/`. Сцену создаёт и открывает `src/boot.ts`; порядок систем —
`Bay` → `Ships` → `Beam` → `Weather` (после `Clock`, `Night`, `Input`). Координаты и размеры
акватории, фонаря и гавани — `core/controls.ts`.

- `world.ts` — `createWorld()`: ночной залив из фонарной комнаты — небо-купол `sky` (градиент от
  синего зенита к светлому горизонту), луна `moon`, лунный свет, вода `water`, рама `lantern-post` /
  `lantern-rail` и стекло `lantern-glass`, временная разметка акватории `bay-bounds` (границы `BAY`,
  для отладки ввода). Камера неподвижна: `CAMERA` (у `LAMP`, fov 62°, горизонт у верхнего края) —
  её же берёт ввод пальцем для проекции на воду. `fogOptions(fog, flash)` — туман по высоте: плотность
  от `weather.fog`, вспышка (`flash`) прореживает. Ближний край `BAY` — z = −17 (ближе — под камерой, не в кадре).
- `beam.ts` — system `Beam`: луч `beam-cone` — мягкая трапеция «фонарь → `spot`», повёрнутая к камере
  (`Material.unlit` transparent, тускнеет к пятну), пятно-ореол `beam-spot` на воде и прожектор
  `Light.spot`; радиус и яркость — `beamRadius(lamp)`. Ведёт туман сцены по `weather.fog` / `flash`.
  `spot`, `weather`, `flash` только читает (пишут `device/input.ts` и `core/night.ts`), отладочных клавиш нет.
- `bay.ts` — system `Bay`: скалы по `seed` на событие `night` (`ROCKS.count`, не ближе `ROCKS.clearance`
  к краю `BAY` и к воротам; лог `[evt] rock <i> x= z= r=`) — экспорт `rocks` (имя, центр, радиус; имена —
  для `nearMiss`). Скала видна только в луче (`beamRadius(lamp)`) или при молнии (`flash`): проявляется
  светлым камнем со свечением и кольцом пены `rock-foam`, вне луча оседает горбиком цвета воды и тонет в
  тумане. Гавань у `HARBOR`: молы `harbor-mole`, огни на концах (красный/зелёный `harbor-light`), причал
  `harbor-quay` с фонарями — вспыхивают, когда корабль вошёл. Экспорт `GATE`, `GATE_RADIUS`, `inGate(x, z)`,
  `rng(seed)` (mulberry32).
- `ships.ts` — system `Ships` (после `Bay`): рыбацкие лодки из примитивов (`ship-<id>`: корпус, рубка,
  мачта, фонарь `ship-lantern` + ореол `ship-glow`). Появляются у горизонта (не у скалы), пока на заливе
  меньше `STAGES[].ships` (`core/night.ts`); имена — по сиду. Состояния: `lost` — дрейф `SHIP.drift`,
  течение `weather.current` сносит, курс гуляет, фонарь мигает, иногда `call`; `lit` — в пятне: поворот
  к пятну не быстрее `SHIP.turnRate`, `SHIP.speed`, у пятна сбавляет ход, ещё `SHIP.memory` с после
  выхода (потом `lost`, `lostTimes` + 1); пятно у ворот — правит прямо в ворота; `docked` — прошёл
  `inGate`, дальше сам к причалу; `wrecked` — ближе `rock.r + SHIP.hitRadius` к скале: крен,
  погружение, шлюпка гребёт к гавани (`[evt] lifeboat <id>`); `waited` — недошедшие по событию `dawn`.
  Перед скалой (`rock.r + SHIP.warnRadius`) — `warn` и `nearMiss`. При молнии корпуса светлеют. Качание —
  `waveAt(x, z, nightTime, weather.wind)`. Единственный писатель `fleet`; лог
  `[evt] ship <id> <состояние> x= z=` (при появлении ещё `name=`), `[evt] warn <id> rock=<i>`, `[evt] call <id>`.
  Без `Physics`: только расстояния; кадр при ускорении ночи делится на шаги по 1/30 с.
- `weather.ts` — system `Weather`: дождь, волна, вспышка молнии по `weather` и `flash`.
  **Каркас** — задача «Шторм и дождь в сером виде».

Тесты: `smoke` — загрузка, `[evt] boot`, кадр (`verify.sh --3d` — настоящие 3D-пиксели); `beam` —
касание старта, пятно пальцем (drag) в четыре точки акватории, потом сценарий `hold` (`Digit2`, сид 7,
пятно в центре) и ускорение ночи (F): кадр в тумане (`[evt] stage fog`), в шторме F обратно ×1 и кадр
на молнии (`[evt] lightning`, через 120 кадров после `speed x1`). Кадры `beam-*.png` — смотреть через
`lecodes render --desktop --script tests/beam.flow.json --width 844 --height 390 --frames 1`
(на desktop expect не ждёт кадров — поэтому в flow явные `frames` перед проверкой);
`ships` — касание старта, сценарий `hold` (`Digit2`) задаёт сид 7, `Digit0` — назад к пальцу; пальцем
(drag по `ms`) пятно ведёт корабль 1 от горизонта в обход скал к воротам (`ship 1 lit` → `ship 1 docked`),
корабль 2 — на скалу (`ship 2 wrecked`, `lifeboat 2`), корабль 3 без луча — потерян и зовёт (`call 3`);
ускорение F до шторма, кадр на молнии, F до рассвета — недошедшие `waited`. Кадры `ships-*.png` —
`lecodes render --desktop --script tests/ships.flow.json --width 844 --height 390 --frames 1`
(на desktop тайминги иные — проверки там мягче: `dawn saved=`, `waited x=`); `weather` — из задачи эпика Must.
