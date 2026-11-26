// Keep-awake без API: в SDK нет способа держать экран (docs `api/index.md` → «Not available»), но пока
// играет видео, его держит системный плеер — по `runtime/media.md` так обычно на iOS и в браузерах,
// на Android — нет. Поэтому всю сессию (идёт / привал) в углу HUD крутится крошечное беззвучное
// видео: 64×64, тёмное, 10 с по кругу (`assets/video/awake.mp4`), на экране — 2×2 pt почти прозрачно.
// Это эксперимент: держит ли экран именно такое видео — проверяется только на телефоне.
//
// Включается при выходе из онбординга (`bus "mode"` синхронно из тапа «старт» — жест, веб разрешит
// воспроизведение), выключается на итоге и в онбординге: там экран может гаснуть. После сворачивания
// ОС ставит плеер на паузу — на `resume` и на касании сцены (веб) запускаем снова.
// Лог: `[evt] awake on|off <режим> n=<номер переключения>`.
import { bus, evt, type Mode } from "../core/events"

const AWAKE: ReadonlySet<Mode> = new Set<Mode>(["walk", "camp"])

export const installKeepAwake = (scene: Scene): void => {
  const player = new VideoPlayer(asset("../../assets/video/awake.mp4"))
  player.loop = true
  player.volume = 0
  let on = false
  let switches = 0 // в логе: flow проверяет, что привал не дёргает видео

  scene.widgets.append(
    UIWidget(UIVideo(player).style({ width: 2, height: 2, objectFit: "fill" }))
      .named("awake")
      .style({ top: 0, left: 0, width: 2, height: 2, opacity: 0.01, pointerEvents: "none" }),
  )

  const kick = (): void => {
    if (on && !player.playing) player.play()
  }

  bus.on("mode", (to) => {
    const want = AWAKE.has(to)
    if (want === on) return
    on = want
    if (on) player.play()
    else player.pause()
    evt("awake", on ? "on" : "off", to, `n=${++switches}`)
  })
  app.addEventListener("resume", kick)
  scene.addEventListener("touchstart", kick)
}
