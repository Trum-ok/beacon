// Каталог звуков: id → файл и базовая громкость. Файлы и лицензии — ASSETS.md; сборка —
// `_raw/audio/build-audio.sh` (море — из исходника freesound, без него — процедурная заглушка;
// остальное синтезирует `_raw/audio/gen_sfx.py`). `asset()` отсутствующего файла — ошибка сборки.
// Форматы: петли — WAV моно (у MP3 паддинг энкодера даёт щелчок на стыке цикла), короткие — MP3 моно.
// Какой звук на какое событие — `cues.ts`.

/** Общая громкость всех звуков игры — множитель поверх баланса каталога (29.11: 1 → 0.8, чуть тише). */
export const MASTER_VOLUME = 0.8

export type SoundDef = {
  /** `asset("../../assets/…")` — литерал, путь от этого файла. */
  src: string
  /** Базовая громкость 0…1: баланс между звуками. `SoundOptions.volume` множится на неё. */
  volume: number
  /** Фоновые петли: в группе звучит одна, новый `loop` плавно вытесняет старую (кроссфейд).
   *  `ambient` — море, `music` — тема (вступление, рассвет) и тревожный слой шторма. */
  group?: "ambient" | "music"
  /** Петля без группы (слой фона: ветер, дождь) — играется только через `sound.loop`. */
  loop?: true
  /** Короткий звук на AudioPlayer: сколько плееров в пуле (одновременных копий), по умолчанию 2. */
  voices?: number
  /** Шина микшера (`buses.ts`, #105): `inside` — фонарная комната (лёгкий reverb), `thunder` — гром
   *  (эхо по силе молнии, глохнет вместе с заливом); без поля — `outside`, залив за стеклом (глохнет, пока
   *  стекло залито). На AudioPlayer-бэкенде шин нет — там поле ничего не меняет. */
  bus?: "inside" | "thunder"
}

export const CATALOG = {
  /** Море: тихие волны у берега, цикл 40 с. */
  "ambient-sea": { src: asset("../../assets/audio/beach.wav"), volume: 0.8, group: "ambient" },
  /** Тема: вступление и тихий вечер, потом стихает под эмбиент; возвращается на рассвете (`cues.ts`). */
  "music-theme": { src: asset("../../assets/audio/theme.mp3"), volume: 0.55, group: "music" },
  /** Тревожный слой шторма — тихо под ветром и громом, на рассвете его вытесняет тема. */
  "music-storm": { src: asset("../../assets/audio/storm.mp3"), volume: 0.4, group: "music" },
  /** Ветер с порывами, петля 8 с; громкость — `weather.wind`. */
  "ambient-wind": { src: asset("../../assets/audio/wind.wav"), volume: 0.7, loop: true },
  /** Дождь: шорох и капли, петля 6 с; громкость — `weather.rain`. */
  "ambient-rain": { src: asset("../../assets/audio/rain.wav"), volume: 0.8, loop: true },

  /** Корабль попал в луч: короткий тёплый гудок. */
  "horn-near": { src: asset("../../assets/audio/horn-near.mp3"), volume: 0.75, voices: 3 },
  /** Потерянный зовёт: гудок вдали, с эхом. */
  "horn-far": { src: asset("../../assets/audio/horn-far.mp3"), volume: 0.55 },
  /** Корабль идёт на скалу: два низких мягких «ду-у… ду-у» вниз; не чаще раза в 6 с (`cues.ts`). */
  "horn-warn": { src: asset("../../assets/audio/horn-warn.mp3"), volume: 0.4 },
  /** Корабль в гавани: колокол «динь-дилинь». */
  bell: { src: asset("../../assets/audio/bell.mp3"), volume: 0.95 },
  /** Крушение: удар о скалу и треск дерева. */
  wreck: { src: asset("../../assets/audio/wreck.mp3"), volume: 0.9 },
  /** Гром — с задержкой после вспышки (`cues.ts`). */
  thunder: { src: asset("../../assets/audio/thunder.mp3"), volume: 0.75, bus: "thunder" },
  /** Оборот заводной рукояти: храповик. */
  ratchet: { src: asset("../../assets/audio/ratchet.mp3"), volume: 0.6, voices: 3, bus: "inside" },
  /** Лампа тускнеет: тихий щелчок. */
  click: { src: asset("../../assets/audio/click.mp3"), volume: 0.6, voices: 1, bus: "inside" },
  /** Чайка в луче: один крик «кии-а». */
  gull: { src: asset("../../assets/audio/gull.mp3"), volume: 0.35, voices: 2 },
  /** Рассвет: чайки вдали. */
  gulls: { src: asset("../../assets/audio/gulls.mp3"), volume: 0.6 },
  /** Вспышка фонаря в ответ на сигнал (тап): «пшш-тинь». */
  flash: { src: asset("../../assets/audio/flash.mp3"), volume: 0.7, voices: 2, bus: "inside" },
  /** Корабль просит ответа (мигает): два свистка вдали. */
  signal: { src: asset("../../assets/audio/signal.mp3"), volume: 0.55 },
  /** Мах по стеклу фонарной: шорох тряпки и короткий скрип (#90). */
  wipe: { src: asset("../../assets/audio/wipe.mp3"), volume: 0.55, voices: 3, bus: "inside" },
  /** Стекло залило дождём: капли стучат по стеклу (#90). */
  drip: { src: asset("../../assets/audio/drip.mp3"), volume: 0.5, voices: 1, bus: "inside" },
  /** Рассвет: лист стопки записок ушёл под низ — шорох бумаги, без тона (у `wipe` скрип-тон — пищал). */
  page: { src: asset("../../assets/audio/page.mp3"), volume: 0.45, voices: 2, bus: "inside" },
} satisfies Record<string, SoundDef>

/** Звук, который есть в каталоге. */
export type KnownSound = keyof typeof CATALOG

/** Неизвестный id — `undefined`: обёртка его только логирует, не играет. */
/** Имя шины микшера для звука (`SoundDef.bus`, по умолчанию `outside`). */
export const busOf = (def: SoundDef): "outside" | "inside" | "thunder" => def.bus ?? "outside"

export const soundDef = (id: string): SoundDef | undefined =>
  (CATALOG as Record<string, SoundDef>)[id]
