# device — датчики и вибрация

Импортирует только `core/`. Пока ничего не подключено в `src/boot.ts` — это помощники для ввода.

- `haptics.ts` — `haptic(style, why)` — единственный вызов `device.vibrate`, лог `[evt] haptic <стиль> <повод>`.
- `tilt.ts` — чтение наклона: `startMotion(interval)` → `true`, если `device.motion.attitude` можно
  читать; `aim(q)` — attitude → `{yaw, pitch, flat}` в градусах; `deadzone`, `softLimit`, `wrapDeg`,
  `deg`. Ориентация заперта в landscape — пересчёта осей не нужно.

Тесты: пока нет (headless без датчиков).
