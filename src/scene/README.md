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
  `Light.spot`; радиус и яркость — `beamRadius(lamp)`; на событие `crank` — короткая вспышка (ярче и шире, ~0,35 с), даже при полном заводе. Ведёт туман сцены по `weather.fog` / `flash`.
  `spot`, `weather`, `flash` только читает (пишут `device/input.ts` и `core/night.ts`), отладочных клавиш нет.
- `bay.ts` — system `Bay`: скалы по `seed` (видны только в луче), гавань — ворота между молами.
  **Каркас** — задача «Корабль, скалы и гавань».
- `ships.ts` — system `Ships` (после `Bay`): корабли lost / lit / docked / wrecked, руление к пятну,
  единственный писатель `fleet`; шлёт `ship`, `call`, `warn`. **Каркас** — та же задача.
- `weather.ts` — system `Weather`: дождь, волна, вспышка молнии по `weather` и `flash`.
  **Каркас** — задача «Шторм и дождь в сером виде».

Тесты: `smoke` — загрузка, `[evt] boot`, кадр (`verify.sh --3d` — настоящие 3D-пиксели); `beam` —
касание старта, пятно пальцем (drag) в четыре точки акватории, потом сценарий `hold` (`Digit2`, сид 7,
пятно в центре) и ускорение ночи (F): кадр в тумане (`[evt] stage fog`), в шторме F обратно ×1 и кадр
на молнии (`[evt] lightning`, через 120 кадров после `speed x1`). Кадры `beam-*.png` — смотреть через
`lecodes render --desktop --script tests/beam.flow.json --width 844 --height 390 --frames 1`
(на desktop expect не ждёт кадров — поэтому в flow явные `frames` перед проверкой);
`ships`, `weather` — из задач эпика Must.
