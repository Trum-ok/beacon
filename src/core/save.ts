// Хранение между запусками: `localStorage`, одно значение JSON на ключ, с номером версии формата.
// Повреждённые, чужой версии или отсутствующие данные — не падаем: вызывающий получает `null` и
// начинает с чистого листа. Ключи — с префиксом проекта; кто какой ключ пишет — у вызывающего.

type Stored<T> = { v: number; data: T }

/** Прочитать значение. Нет / битое / другая версия / не прошло `valid` → `null`. */
export const loadSave = <T>(key: string, version: number, valid: (x: unknown) => x is T): T | null => {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(key)
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw) as Partial<Stored<unknown>> | null
    if (parsed && parsed.v === version && valid(parsed.data)) return parsed.data
  } catch {
    // битый JSON — как будто сохранения нет
  }
  console.log(`[save] ${key}: unreadable, ignored`)
  return null
}

/** Записать значение. Ошибка хранилища — только лог. */
export const writeSave = <T>(key: string, version: number, data: T): void => {
  try {
    localStorage.setItem(key, JSON.stringify({ v: version, data } satisfies Stored<T>))
  } catch (e) {
    console.log(`[save] ${key}: write failed: ${String(e)}`)
  }
}
