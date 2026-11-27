# device — ввод луча, жизненный цикл, датчики, вибрация

Импортирует только `core/`. Подключено в `src/boot.ts`: system `Input`, `installLifecycle()`.

- `input.ts` — три источника за интерфейсом `AimSource` (`tilt` / `finger` / `script`) → нормированная
  точка `Aim` (u, v) → сглаживание и отображение в `BAY` → signal `spot`, `inputKind`; формат
  сценария `InputScript`. На `recenter` — новый «ноль» наклона. **Каркас** — задача «Ввод».
- `lifecycle.ts` — `installLifecycle()`: `app` pause / resume → события `pause` / `resume`.
  **Каркас** — задача «Ввод».
- `haptics.ts` — `haptic(style, why)` — единственный вызов `device.vibrate`, лог `[evt] haptic <стиль> <повод>`.
- `tilt.ts` — чтение наклона: `startMotion(interval)` → `true`, если `device.motion.attitude` можно
  читать; `aim(q)` — attitude → `{yaw, pitch, flat}` в градусах; `deadzone`, `softLimit`, `wrapDeg`,
  `deg`. Ориентация заперта в landscape — пересчёта осей не нужно.

Тесты: `input` — палец и сценарий двигают `spot`, пауза (задача «Ввод»); наклон — только на телефоне.
