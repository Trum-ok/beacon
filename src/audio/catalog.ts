// Каталог звуков: id → файл и базовая громкость. Файлы и лицензии — ASSETS.md; сборка из
// исходников — `_raw/audio/build-audio.sh` (без исходника он кладёт процедурную заглушку:
// `asset()` отсутствующего файла — ошибка сборки, поэтому файл по пути должен быть всегда).
// Форматы — WAV моно: у MP3 паддинг энкодера даёт щелчок на стыке цикла.

export type SoundDef = {
  /** `asset("../../assets/…")` — литерал, путь от этого файла. */
  src: string
  /** Базовая громкость 0…1: баланс между звуками. `SoundOptions.volume` множится на неё. */
  volume: number
  /** Фоновые петли: в группе звучит одна, новый `loop` плавно вытесняет старую (кроссфейд). */
  group?: "ambient"
}

export const CATALOG = {
  /** Море: тихие волны у берега, цикл 40 с. */
  "ambient-sea": { src: asset("../../assets/audio/beach.wav"), volume: 0.8, group: "ambient" },
} satisfies Record<string, SoundDef>

/** Звук, который есть в каталоге. */
export type KnownSound = keyof typeof CATALOG

/** Неизвестный id — `undefined`: обёртка его только логирует, не играет. */
export const soundDef = (id: string): SoundDef | undefined =>
  (CATALOG as Record<string, SoundDef>)[id]
