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
- `beam.ts` — system `Beam`: луч `beam-cone` — мягкая трапеция «фонарь → `spot`», повёрнутая к камере
  (`Material.unlit` transparent, тускнеет к пятну), пятно-ореол `beam-spot` на воде и прожектор
  `Light.spot`; радиус и яркость — `beamRadius(lamp)`; на событие `crank` — короткая вспышка (ярче и шире, ~0,35 с), даже при полном заводе. Ведёт туман сцены по `weather.fog` / `flash`.
  `spot`, `weather`, `flash` только читает (пишут `device/input.ts` и `core/night.ts`), отладочных клавиш нет.
- `bay.ts` — system `Bay`: скалы по `seed` (видны только в луче), гавань — ворота между молами.
  **Каркас** — задача «Корабль, скалы и гавань».
- `ships.ts` — system `Ships` (после `Bay`): корабли lost / lit / docked / wrecked, руление к пятну,
  единственный писатель `fleet`; шлёт `ship`, `call`, `warn`. **Каркас** — та же задача.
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

Тесты: `smoke` — загрузка, `[evt] boot`, кадр (`verify.sh --3d` — настоящие 3D-пиксели); `beam` —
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
и что после скриншота нет `flash off`); `ships` — из задач эпика Must.
