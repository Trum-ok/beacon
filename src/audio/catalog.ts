// Каталог звуков: id → файл и базовая громкость. Файлы и лицензии — ASSETS.md; сборка из
// исходников — `_raw/audio/build-audio.sh` (без исходников он кладёт процедурные заглушки:
// `asset()` отсутствующего файла — ошибка сборки, поэтому файл по пути должен быть всегда).
// Форматы — WAV моно: у MP3 паддинг энкодера даёт щелчок на стыке цикла.

export type SoundDef = {
  /** `asset("../../assets/…")` — литерал, путь от этого файла. */
  src: string
  /** Базовая громкость 0…1: баланс между звуками. `SoundOptions.volume` множится на неё. */
  volume: number
  /** Эмбиенты биомов: в группе звучит один, новый `loop` плавно вытесняет старый (кроссфейд). */
  group?: "ambient"
}

export const CATALOG = {
  "ambient-beach": { src: asset("../../assets/audio/beach.wav"), volume: 0.8, group: "ambient" },
  /** Луг: ветер в траве (пока нет основы с птицами — только он; #37). */
  "ambient-meadow": { src: asset("../../assets/audio/meadow.wav"), volume: 0.8, group: "ambient" },
  campfire: { src: asset("../../assets/audio/campfire.wav"), volume: 0.9 },
  /** Ветка упала в огонь: «вух» и густой треск, ~1.6 с, разово (#38). */
  crackle: { src: asset("../../assets/audio/crackle.wav"), volume: 1 },
} satisfies Record<string, SoundDef>

/** Звук, который есть в каталоге. */
export type KnownSound = keyof typeof CATALOG

/** Неизвестный id — `undefined`: обёртка его только логирует, не играет. */
export const soundDef = (id: string): SoundDef | undefined =>
  (CATALOG as Record<string, SoundDef>)[id]
