// Ввод луча: три источника за одним интерфейсом → одно сглаженное пятно на заливе (`spot`).
//
// - `tilt` — наклон телефона (`device.motion.attitude` от позы старта, `recenter()`), основной;
// - `finger` — палец по экрану (симулятор, веб, разработка; где нет датчиков);
// - `script` — записанный ввод по кадрам (headless-тесты и видео): тот же сид + сценарий → та же ночь.
//
// Источник отдаёт нормированную точку (u, v) ∈ [−1, 1]²: u — вправо, v — к горизонту. Система `Input`
// выбирает источник, сглаживает (`SMOOTH`) и отображает в акваторию (`BAY`) — пишет `spot` и
// `inputKind`. Все числа — `core/controls.ts`. Рукоять — не здесь (`ui/crank.ts`): она про завод, не про пятно.
//
// КАРКАС: интерфейс и формат сценария — контракт; источники и система — задача «Ввод» (эпик Must).
import { Clock } from "../core/clock"
import type { InputKind } from "../core/state"

/** Нормированная точка прицела: u — вправо, v — к горизонту, обе в −1…1. */
export type Aim = { u: number; v: number }

/** Источник ввода. `read` зовётся раз в кадр; `null` — источник сейчас ничего не говорит (палец не
 *  касается) — пятно стоит на месте. */
export interface AimSource {
  readonly kind: InputKind
  /** Включить; `false` — источник недоступен на этом хосте (нет датчиков). */
  start(): Promise<boolean>
  read(dt: number): Aim | null
  /** Принять текущую позу за центр (только `tilt`; остальные — no-op). */
  recenter(): void
  stop(): void
}

/** Сценарий ввода — записанная ночь для тестов и видео. Ключевые кадры прицела интерполируются
 *  линейно; кадры — от старта ночи, шаг часов фиксированный (`clock.setFixedStep(1 / fps)`).
 *  Пока `inputKind` = `script`, завод лампы не убывает (`ui/crank.ts`). */
export type InputScript = {
  name: string
  seed: number
  fps: number
  aim: { f: number; u: number; v: number }[]
}

/** Пишет `spot` из выбранного источника. Подключает `src/boot.ts` после `Clock`, до сцены. */
export class Input extends System<"input"> {
  static after = [Clock]
  update(): void {}
}
