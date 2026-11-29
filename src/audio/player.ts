// Обёртка звука: одна точка для всех областей; звуки — по id из `catalog.ts`. Слушатели шины
// (какой звук на какое событие) — `cues.ts`; вход — `installSound` в `sound.ts`.
//
// Бэкенд выбирается на звук при первом запуске:
// - `audio` (игровой микшер) — где `audio.supported`: iOS, desktop, headless-тест (`expect.audio`);
// - иначе `AudioPlayer` — Android и веб (там `audio` — заглушка, docs runtime/audio.md). Короткие
//   звуки там играет пул заранее созданных плееров (`POOL`): создать плеер на каждый отклик — задержка
//   и утечка на Android.
// Не декодировался файл в микшере → тот же звук через AudioPlayer. Нет файла/плеера → тишина, не ошибка.
//
// Громкость звука = база из каталога × `volume` из вызова × плавный «гейн» (фейды, кроссфейд, пауза).
// Фейды считаем сами (оба бэкенда одинаково): таймер тикает, только пока что-то плавно меняется.
//
// Звук молчит до `unlock()` — первого касания (веб не даёт играть без жеста; на телефоне — тот же
// сценарий, чтобы не было сюрпризов). При сворачивании (`app` pause) всё замолкает, при возврате
// зацикленное плавно возвращается. Лог `[evt] sound loop|once|stop|volume <id>` — для flow-тестов;
// пишется при каждом действительном изменении, даже пока звук заперт.
import { evt } from "../core/events"
import { busOf, CATALOG, MASTER_VOLUME, soundDef, type SoundDef } from "./catalog"

/** Имя звука из каталога (`catalog.ts`). Неизвестное — только лог. */
export type SoundId = string

export type SoundOptions = {
  /** 0…1, по умолчанию 1 (умножается на базовую громкость из каталога). */
  volume?: number
  /** Плавное появление / затухание, секунды. */
  fade?: number
}

/** Кроссфейд эмбиентов, если в `loop` не задан `fade`. */
const AMBIENT_XFADE = 4
/** Плавный вход после касания-разблокировки и после возврата в приложение. */
const WAKE_FADE = 1.2
const TICK_MS = 50

// ── бэкенды ───────────────────────────────────────────────────────────────────

/** Зацикленная дорожка одного звука. Все методы безопасны в любом порядке. */
interface Track {
  readonly kind: "engine" | "player"
  play(volume: number): void
  setVolume(volume: number): void
  pause(): void
  dispose(): void
}

/** Загруженные клипы микшера: id → Sound, или null, если не декодировался. */
const clips = new Map<string, Promise<Sound | null>>()
const loadClip = (id: string, def: SoundDef): Promise<Sound | null> => {
  let p = clips.get(id)
  if (!p) {
    p = Sound.load(def.src)
      .then((s) => (s.ready ? s : null))
      .catch((e: unknown) => {
        evt("sound", "error", id, String(e).slice(0, 80))
        return null
      })
    clips.set(id, p)
  }
  return p
}

class EngineTrack implements Track {
  readonly kind = "engine"
  private voice: Voice | null = null
  private want = false
  private volume = 0
  private dead = false

  constructor(private id: string, private def: SoundDef, private onFail: () => void) {
    void loadClip(id, def).then((clip) => {
      if (this.dead) return
      if (!clip) return this.onFail()
      if (this.want) this.start(clip)
    })
  }

  private start(clip: Sound): void {
    if (this.voice?.playing) return
    this.voice = audio.play(clip, { loop: true, volume: this.volume, bus: busOf(this.def), priority: 5 })
  }

  play(volume: number): void {
    this.want = true
    this.volume = volume
    void loadClip(this.id, this.def).then((clip) => {
      if (clip && this.want && !this.dead) this.start(clip)
    })
  }

  setVolume(volume: number): void {
    this.volume = volume
    if (this.voice) this.voice.volume = volume
  }

  pause(): void {
    this.want = false
    this.voice?.stop()
    this.voice = null
  }

  dispose(): void {
    this.pause()
    this.dead = true
  }
}

class PlayerTrack implements Track {
  readonly kind = "player"
  private player: AudioPlayer

  constructor(def: SoundDef) {
    this.player = new AudioPlayer(def.src)
    this.player.loop = true
  }

  play(volume: number): void {
    this.player.volume = volume
    this.player.play() // повторный play() безопасен; в вебе — повтор из жеста «будит» плеер
  }

  setVolume(volume: number): void { this.player.volume = volume }
  pause(): void { this.player.pause() }
  dispose(): void { this.player.stop() }
}

// ── каналы (зацикленные звуки) ────────────────────────────────────────────────

type Channel = {
  id: string
  def: SoundDef | undefined
  /** Цель громкости из вызова, 0…1 (без базы каталога). */
  level: number
  /** Текущий гейн и куда он плавно идёт. */
  gain: number
  target: number
  /** Скорость изменения гейна, ед./с; Infinity — сразу. */
  rate: number
  stopping: boolean
  track: Track | null
}

const channels = new Map<string, Channel>()
let unlocked = false
let paused = false
let timer = 0
let lastTick = 0

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))

const rampTo = (ch: Channel, target: number, fade: number | undefined): void => {
  ch.target = clamp01(target)
  const d = Math.abs(ch.target - ch.gain)
  ch.rate = fade && fade > 0 && d > 0 ? d / fade : Infinity
  if (ch.rate === Infinity) ch.gain = ch.target
  apply(ch)
  ensureTimer()
}

const outVolume = (ch: Channel): number => clamp01(MASTER_VOLUME * (ch.def?.volume ?? 1) * ch.gain)

const makeTrack = (ch: Channel): Track | null => {
  const def = ch.def
  if (!def) return null
  if (audio.supported) {
    return new EngineTrack(ch.id, def, () => {
      // клип не декодировался в микшере — пробуем платформенный плеер
      if (channels.get(ch.id) !== ch) return
      ch.track = new PlayerTrack(def)
      if (unlocked && !paused) ch.track.play(outVolume(ch))
    })
  }
  return new PlayerTrack(def)
}

/** Отдать текущее состояние канала бэкенду. */
const apply = (ch: Channel): void => {
  if (!unlocked || paused) return
  if (!ch.track) {
    if (ch.stopping) return
    ch.track = makeTrack(ch)
    ch.track?.play(outVolume(ch))
    return
  }
  ch.track.setVolume(outVolume(ch))
}

const finish = (ch: Channel): void => {
  ch.track?.dispose()
  ch.track = null
  if (channels.get(ch.id) === ch) channels.delete(ch.id)
}

const tick = (): void => {
  const now = Date.now()
  const dt = Math.min(0.5, Math.max(0, (now - lastTick) / 1000))
  lastTick = now
  let moving = false
  for (const ch of [...channels.values()]) {
    if (ch.gain !== ch.target) {
      const step = ch.rate * dt
      ch.gain = Math.abs(ch.target - ch.gain) <= step ? ch.target : ch.gain + Math.sign(ch.target - ch.gain) * step
      apply(ch)
    }
    if (ch.stopping && ch.gain === 0) finish(ch)
    else if (ch.gain !== ch.target) moving = true
  }
  if (!moving) {
    clearInterval(timer)
    timer = 0
  }
}

const ensureTimer = (): void => {
  if (timer) return
  lastTick = Date.now()
  timer = setInterval(tick, TICK_MS)
  tick() // мгновенные изменения и мгновенный stop — сразу
}

/** Вход для всех каналов после разблокировки или возврата: с нуля плавно до цели. */
const wakeAll = (): void => {
  for (const ch of [...channels.values()]) {
    if (ch.stopping) {
      finish(ch)
      continue
    }
    ch.gain = 0
    if (ch.track) ch.track.play(0) // после паузы дорожка есть, но стоит
    else apply(ch)
    rampTo(ch, ch.level, WAKE_FADE)
  }
}

// ── пул плееров для коротких звуков (AudioPlayer-бэкенд) ──────────────────────

/** Сколько одновременных копий короткого звука (каталог, `voices`; по умолчанию 2). */
const POOL = 2
const pools = new Map<string, { players: AudioPlayer[]; next: number }>()

const poolFor = (id: string, def: SoundDef): { players: AudioPlayer[]; next: number } => {
  let p = pools.get(id)
  if (!p) {
    p = { players: [], next: 0 }
    for (let i = 0; i < (def.voices ?? POOL); i++) p.players.push(new AudioPlayer(def.src))
    pools.set(id, p)
  }
  return p
}

/** Свободный плеер пула (иначе — самый давний), с начала: на iOS доигравший плеер без `time = 0` молчит. */
const playPooled = (id: string, def: SoundDef, volume: number): void => {
  const p = poolFor(id, def)
  let pl = p.players.find((x) => !x.playing)
  if (!pl) {
    pl = p.players[p.next % p.players.length]
    p.next += 1
    pl.stop()
  }
  pl.time = 0
  pl.volume = volume
  pl.play()
}

/** Заранее создать плееры всех коротких звуков (только AudioPlayer-бэкенд). */
const warmPools = (): void => {
  if (audio.supported) return
  for (const [id, def] of Object.entries(CATALOG) as Array<[string, SoundDef]>) {
    if (!def.group && !def.loop) poolFor(id, def)
  }
}

/** Прогрев во время вступления: по одному звуку каждые `WARM.every` мс (без пика на кадре) — клипы
 *  микшера декодируются, на AudioPlayer-бэкенде создаются плееры пула. Ничего не играет: звук
 *  по-прежнему молчит до `unlock()` (первого касания), `unlock` только находит всё готовым. */
const WARM = { delay: 600, every: 120 }
const warmAll = (): void => {
  const todo = Object.entries(CATALOG) as Array<[string, SoundDef]>
  let i = 0
  const t = setInterval(() => {
    const next = todo[i++]
    if (!next) return clearInterval(t)
    const [id, def] = next
    if (audio.supported) void loadClip(id, def)
    else if (!def.group && !def.loop) poolFor(id, def)
  }, WARM.every)
}

// ── API ───────────────────────────────────────────────────────────────────────

export const sound = {
  /**
   * Зациклить (фон, петля). Повторный вызов с тем же id — ничего не делает (громкость —
   * `volume`). Звук группы `ambient` вытесняет прежний эмбиент кроссфейдом.
   */
  loop(id: SoundId, opts: SoundOptions = {}): void {
    const level = clamp01(opts.volume ?? 1)
    let ch = channels.get(id)
    if (ch && !ch.stopping) return
    evt("sound", "loop", id)
    const def = soundDef(id)
    if (def?.group) {
      for (const other of channels.values()) {
        if (other !== ch && !other.stopping && other.def?.group === def.group) {
          sound.stop(other.id, { fade: opts.fade ?? AMBIENT_XFADE })
        }
      }
    }
    if (ch) {
      ch.stopping = false // затухал — возвращаем с текущей громкости
    } else {
      ch = { id, def, level, gain: 0, target: 0, rate: Infinity, stopping: false, track: null }
      channels.set(id, ch)
    }
    ch.level = level
    rampTo(ch, level, def?.group ? (opts.fade ?? AMBIENT_XFADE) : opts.fade)
  },

  /** Плавно сменить громкость зацикленного звука (0…1, как `volume` в `loop`). */
  volume(id: SoundId, volume: number, opts: Pick<SoundOptions, "fade"> = {}): void {
    const ch = channels.get(id)
    const level = clamp01(volume)
    if (!ch || ch.stopping || ch.level === level) return
    evt("sound", "volume", id, level)
    ch.level = level
    rampTo(ch, level, opts.fade)
  },

  /** Сыграть один раз поверх (отклик на действие). До разблокировки и в фоне — пропускается. */
  once(id: SoundId, opts: SoundOptions = {}): void {
    evt("sound", "once", id)
    const def = soundDef(id)
    if (!def || !unlocked || paused) return
    const volume = clamp01(MASTER_VOLUME * def.volume * (opts.volume ?? 1))
    if (!audio.supported) return playPooled(id, def, volume)
    void loadClip(id, def).then((clip) => {
      if (paused) return
      if (clip) audio.play(clip, { volume, fade: opts.fade ?? 0, bus: busOf(def) })
      else playPooled(id, def, volume)
    })
  },

  /** Остановить зацикленный звук (с `fade` — плавно). Не игравший — ничего не делает. */
  stop(id: SoundId, opts: SoundOptions = {}): void {
    const ch = channels.get(id)
    if (!ch || ch.stopping) return
    evt("sound", "stop", id)
    ch.stopping = true
    rampTo(ch, 0, opts.fade)
  },

  /**
   * Первое касание: с этого момента звук реально играет. Повторные вызовы в вебе ещё раз зовут
   * `play()` из жеста — браузер мог отказать первому (тогда `playing` врёт `true`).
   */
  unlock(): void {
    if (unlocked) {
      if (device.platform === "web" && !paused) for (const ch of channels.values()) ch.track?.play(outVolume(ch))
      return
    }
    unlocked = true
    evt("sound", "unlock", audio.supported ? "engine" : "player")
    warmPools()
    if (!paused) wakeAll()
  },
}

/** Жизненный цикл: сворачивание глушит, возврат плавно возвращает. Касание сцены — разблокировка. */
export const installPlayer = (scene: Scene): void => {
  scene.addEventListener("touchstart", () => sound.unlock())
  setTimeout(warmAll, WARM.delay)
  app.addEventListener("pause", () => {
    if (paused) return
    paused = true
    evt("sound", "pause")
    for (const ch of channels.values()) {
      ch.track?.pause()
      // stop() в микшере и pause() плеера: звук прервался, вход после возврата — с нуля
      ch.gain = 0
    }
  })
  app.addEventListener("resume", () => {
    if (!paused) return
    paused = false
    evt("sound", "resume")
    if (unlocked) wakeAll()
  })
}
