// Стена записок в фонарной комнате (#91): записки капитанов прошлых ночей копятся от ночи к ночи
// (`core/save.ts`), видны в комнате. Шаг 0 (#88) — заглушка: система подключена в `src/boot.ts`, узлы
// стены добавляет в сцену сама (`this.scene.add`), `scene/world.ts` не трогает.
import { Clock } from "../core/clock"

export class NotesWall extends System<"notesWall"> {
  static after = [Clock]
  update(): void {}
}
