// Корабли: потерян / в луче / в гавани / разбит; руление «иди к пятну» без физики. Единственный
// писатель `fleet`; шлёт `ship`, `call`, `warn` (`core/events.ts`).
// КАРКАС: задача «Корабль, скалы и гавань» (эпик Must).
import { Bay } from "./bay"

/** Спавнит корабли по этапу ночи, ведёт их к пятну. Подключает `src/boot.ts` после `Bay`. */
export class Ships extends System<"ships"> {
  static after = [Bay]
  update(): void {}
}
