# scene — 3D-сцена залива

Импортирует только `core/` и `scene/`. Сцену создаёт и открывает `src/boot.ts`; порядок систем —
`Bay` → `Ships` → `Beam` → `Weather` (после `Clock`, `Night`, `Input`). Координаты и размеры
акватории, фонаря и гавани — `core/controls.ts`.

- `world.ts` — `createWorld()`: ночной залив из фонарной комнаты — небо-купол `sky` (градиент от
  синего зенита к светлому горизонту), луна `moon`, лунный свет, вода `water`, рама `lantern-post` /
  `lantern-rail` и стекло `lantern-glass`, временная разметка акватории `bay-bounds` (границы `BAY`,
  для отладки ввода). Камера неподвижна: `CAMERA` (у `LAMP`, fov 62°, горизонт у верхнего края) —
  её же берёт ввод пальцем для проекции на воду. `fogOptions(fog, flash)` — туман по высоте: плотность
  от `weather.fog`, вспышка (`flash`) прореживает. Ближний край `BAY` (z = −10) под камерой не в кадре.
- `beam.ts` — system `Beam`: луч `beam-cone` — мягкая трапеция «фонарь → `spot`», повёрнутая к камере
  (`Material.unlit` transparent, тускнеет к пятну), пятно-ореол `beam-spot` на воде и прожектор
  `Light.spot`; радиус и яркость — `beamRadius(lamp)`. Ведёт туман сцены по `weather.fog` / `flash`.
  Отладка, пока ввод и ночь не пишут сами: **F6** — пятно в следующую тестовую точку
  (`[evt] beam probe N x=… z=…`), **F7** — туман обычный → густой → густой со вспышкой
  (`[evt] beam fog N fog=… flash=…`).
- `bay.ts` — system `Bay`: скалы по `seed` (видны только в луче), гавань — ворота между молами.
  **Каркас** — задача «Корабль, скалы и гавань».
- `ships.ts` — system `Ships` (после `Bay`): корабли lost / lit / docked / wrecked, руление к пятну,
  единственный писатель `fleet`; шлёт `ship`, `call`, `warn`. **Каркас** — та же задача.
- `weather.ts` — system `Weather`: дождь, волна, вспышка молнии по `weather` и `flash`.
  **Каркас** — задача «Шторм и дождь в сером виде».

Тесты: `smoke` — загрузка, `[evt] boot`, кадр (`verify.sh --3d` — настоящие 3D-пиксели); `beam` —
пятно в четырёх точках акватории (F6) и туман густой / с молнией (F7), кадры `beam-*.png` — смотреть
через `lecodes render --desktop --script tests/beam.flow.json --width 844 --height 390 --frames 1`;
`ships`, `weather` — из задач эпика Must.
