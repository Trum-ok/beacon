// Клавиши разработки и тестов (flow-шаг `key`). Отдельный файл: в `input.ts` имя `Input` занято
// системой ввода и закрывает глобальный `Input` SDK.

/** Подписка на нажатие клавиши (без автоповтора). `code` — KeyboardEvent.code: `"Digit1"`. */
export const onKeyDown = (fn: (code: string) => void): void => {
  Input.on("keydown", (e) => {
    if (!e.repeat) fn(e.code)
  })
}
