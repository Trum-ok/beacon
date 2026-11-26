// Обёртка звука: одна точка для всех областей. Внутри — AudioPlayer (везде) и/или `audio`
// (iOS) — решает #21. Заглушка: без ассетов, только пишет `[evt] sound …` для тестов.
import { evt } from "../core/events"

/** Имя звука из каталога (появится в #21 вместе с файлами). */
export type SoundId = string

export type SoundOptions = {
  /** 0…1, по умолчанию 1. */
  volume?: number
  /** Плавное появление / затухание, секунды. */
  fade?: number
}

export const sound = {
  /** Зациклить (эмбиент, костёр). Повторный вызов с тем же id — ничего не делает. */
  loop(id: SoundId, _opts?: SoundOptions): void { evt("sound", "loop", id) },
  /** Сыграть один раз (шаг, треск ветки, искры). */
  once(id: SoundId, _opts?: SoundOptions): void { evt("sound", "once", id) },
  /** Остановить зацикленный звук. */
  stop(id: SoundId, _opts?: SoundOptions): void { evt("sound", "stop", id) },
}
