# scene — 3D-сцена залива

Импортирует только `core/` и `scene/`. Сцену создаёт и открывает `src/boot.ts`; порядок систем —
`Bay` → `Ships` → `Beam` → `Weather` (после `Clock`, `Night`, `Input`). Координаты и размеры
акватории, фонаря и гавани — `core/controls.ts`.

- `world.ts` — `createWorld()`: ночной залив из фонарной комнаты — небо-купол `sky` (градиент от
  синего зенита к светлому горизонту), луна `moon`, лунный свет (`NIGHT_LIGHT` — база для вспышки), рама `lantern-post` /
  `lantern-rail` и стекло `lantern-glass`, временная разметка акватории `bay-bounds` (границы `BAY`,
  для отладки ввода). Камера неподвижна: `CAMERA` (у `LAMP`, fov 62°, горизонт у верхнего края) —
  её же берёт ввод пальцем для проекции на воду. `fogOptions(fog, flash)` — туман по высоте: плотность
  от `weather.fog`, вспышка (`flash`) прореживает и высветляет его. Ближний край `BAY` — z = −17 (ближе — под камерой, не в кадре).
  Воды здесь нет — её строит `weather.ts`.
- `intro.ts` — system `Intro` (после `Clock`): вступление на `phase` = `intro` — проезд камеры ~4,4 с
  (`Timeline` со свободным значением 0…1 → сплайн по ключам `PATH`): с воды на маяк, вдоль берега,
  мимо фонарной комнаты снаружи и внутрь — садится ровно на план `CAMERA`, потом `endIntro("end")`
  (`core/night.ts`) → `start`. Снаружи — башня `intro-tower` (`lighthouse.glb`, фонарная комната вокруг
  `LAMP`; прячется, когда камера ближе `TOWER.hideWithin`) и мыс `intro-headland`; после проезда обе
  скрыты, ночью кадр прежний. Если `phase` ушла из `intro` раньше (касание — `ui/start.ts`, сценарий
  ввода), проезд обрывается и камера встаёт на план. Лог `[evt] intro play ms=…`, `[evt] intro end|skip`.
  На повторе («Ещё ночь») проезда нет.
- `beam.ts` — system `Beam`: луч `beam-cone` — мягкая трапеция «фонарь → `spot`», повёрнутая к камере
  (`Material.unlit` transparent, тускнеет к пятну), пятно-ореол `beam-spot` на воде и прожектор
  `Light.spot`; радиус и яркость — `beamRadius(lamp)`; на событие `crank` — короткая вспышка (ярче и шире, ~0,35 с), даже при полном заводе. Ведёт туман сцены по `weather.fog` / `flash`.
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
- `weather.ts` — system `Weather` (последней): вода, дождь и молния; `weather`, `flash` только читает.
  - Вода `water` — сетка-трапеция до горизонта (45×41 вершин, ряды гуще у берега), высоты — общая
    волна `waveAt(x, z, waveTime(), weather.wind)` из `core/wave.ts` (к горизонту гаснет), нормали
    с усилением ×3 — волна читается светом. Пересобирается через кадр (30 Гц). **Корабли качаются по
    той же функции**: `waveAt(x, z, nightTime, weather.wind)` (ночью `waveTime()` = `nightTime`;
    `waveTime` экспортируется для тех, кому нужна вода и вне ночи).
  - Дождь — три `Particles` (`render: "stretch"`, частота ∝ `weather.rain`, снос ∝ `weather.wind`):
    `rain-near` у стекла фонарной комнаты (плотный, бледный), `rain-beam` — столб над `spot` в радиусе
    луча (тёплый, `blend: "add"` — капли в луче ярче), `rain-bay` — редкий и тусклый над всем `BAY`
    (мелкий на экране — заливка дешёвая). `[evt] rain 0.05` — дождь пошёл, `rain 1.00` — в полную силу,
    `rain 0.00` — кончился.
  - Молния, пока `flash` > 0: лунный свет ×(1 + 9·flash), окружение ×(1 + 3·flash), засветка неба
    `flash-sky` и кадра `flash-veil`, туман высветляется; зигзаг `lightning-bolt` у горизонта (форма —
    от номера удара) в первые доли вспышки. `[evt] flash on` / `flash off`. Корабли и скалы на вспышке
    показывают сами (`bay.ts`, `ships.ts` читают `flash`).

Тесты: `intro` — проезд (`intro play`, середина без фразы) → `intro end` → старт → касание → `night`;
рассвет → «Ещё ночь» без проезда (кадры `intro-0/mid/start.png` — `lecodes render --desktop --script
tests/intro.flow.json --width 844 --height 390 --frames 1`); `intro-skip` — касание `intro` пропускает
(`intro skip`) → старт → ночь;
`smoke` — загрузка, `[evt] boot`, кадр (`verify.sh --3d` — настоящие 3D-пиксели); `beam` —
касание старта, пятно пальцем (drag) в четыре точки акватории, потом сценарий `hold` (`Digit2`, сид 7,
пятно в центре) и ускорение ночи (F): кадр в тумане (`[evt] stage fog`), в шторме F обратно ×1 и кадр
на молнии (`[evt] lightning`, через 120 кадров после `speed x1`). Кадры `beam-*.png` — смотреть через
`lecodes render --desktop --script tests/beam.flow.json --width 844 --height 390 --frames 1`
(на desktop expect не ждёт кадров — поэтому в flow явные `frames` перед проверкой);
`weather` — сценарий `hold` (Digit2, сид 7), кадры тихо (`weather-calm`), дождь (`weather-rain`,
F ×30 до `[evt] rain 0.05`, кадр на ×1), шторм (`weather-storm`, ×1 с 115-й секунды) и вспышка
(`weather-flash`, `[evt] flash on`, на ×1 — при ×30 вспышка короче кадра). Клавиши — `keyDown`/`keyUp`
(шаг `key` в headless съедает ~90 кадров, на ×30 это 45 с ночи). Кадры — `lecodes render --desktop
--script tests/weather.flow.json --width 844 --height 390 --frames 1 --out-dir tests/.shots/weather`
(на desktop шаг вспышки попадает в неё точно по кадрам — при правке шагов проверить `flash on` в логе
и что после скриншота нет `flash off`);
`ships` — касание старта, сценарий `guide` (`Digit3`, сид 7, завод не убывает) — пятно по ключевым
кадрам ведёт корабль 1 от горизонта в обход скал к воротам (`ship 1 lit` → `ship 1 docked`),
корабль 2 — на скалу (`ship 2 wrecked`, `lifeboat 2`), корабль 3 без луча — потерян и зовёт (`call 3`);
ускорение F до шторма, кадр на молнии, F до рассвета — недошедшие `waited`. Кадры `ships-*.png` —
`lecodes render --desktop --script tests/ships.flow.json --width 844 --height 390 --frames 1`
(на desktop тайминги иные — проверки там мягче: `dawn saved=`, `waited x=`); путь пятна завязан на
сид 7, `HARBOR` и `ROCKS` — меняя их, перепроверить `guide` (`device/input.ts`).
