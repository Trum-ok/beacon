// Вступление (#66): проезд камеры от залива к фонарной комнате, `phase` = `intro` → `start`.
// Заготовка контракта: подключена в `src/boot.ts` после `Clock`; содержимое — задача #66.

/** Проезд камеры на `phase` = `intro`; касание пропускает. Подключает `src/boot.ts`. */
export class Intro extends System<"intro"> {
  update(): void {}
}
