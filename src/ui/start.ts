// Вступление и экран старта. Пока камера едет к фонарной комнате (`phase` = `intro`) — название «Маяк»
// проявляется внизу, касание в любом месте пропускает проезд (`intro` → `endIntro("skip")`). Потом —
// одна фраза «Держи телефон перед собой — ты светишь» поверх плана ночи; касание → `startNight()`.
import { endIntro, startNight } from "../core/night"
import { best, loading, phase, portrait } from "../core/state"

const title = font("lora", { weights: [700], italic: true })
const body = font("nunito")

const GOLD = "#ffe3a8"

/** Виджеты вступления и старта поверх сцены. Подключает `src/boot.ts` (последним — сверху). */
export const mountStart = (scene: Scene): void => {
  // ── вступление: название и тихая подсказка, касание — пропуск ──
  const name = UIText("Маяк").style({
    fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 40, color: GOLD,
  })
  // пропуск — плашкой в тон HUD (тёмно-синяя, тёплый текст), но тише заголовка
  const skip = UIText("коснись, чтобы пропустить").style({
    fontFamily: body, fontSize: 16, fontWeight: 700, color: "#fff1d0",
    bgColor: "rgba(10,20,44,0.62)", px: 12, py: 5, borderRadius: 14, mt: 6,
  })
  // мягкая тёмная вуаль под названием: «Маяк» не тонет в ярком пятне луча и огнях залива
  const plate = UIColumn(name, skip).style({
    alignItems: "flex-start", px: 16, pt: 4, pb: 12, ml: -16, borderRadius: 26, opacity: 0,
    bgColor: "rgba(8,16,40,0.34)", boxShadow: "0 0 48px 24px rgba(8,16,40,0.34)",
  })
  const intro = UIButton(plate)
    .named("intro")
    .style({
      flex: 1, flexDirection: "column", alignItems: "flex-start", justifyContent: "flex-end",
      pl: "max(comfort-left, 48px)", pr: "max(comfort-right, 48px)", pb: "max(comfort-bottom, 28px)",
      // низ кадра чуть темнее — подложка под вуаль, сцена над горизонтом не тронута
      bgGradient: "linear-gradient(to top, rgba(6,12,32,0.45), rgba(6,12,32,0) 45%)",
    })
    .onClick(() => endIntro("skip"))
  scene.widgets.append(
    UIWidget(intro).style({
      top: 0, left: 0, right: 0, bottom: 0,
      // на загрузке кнопки пропуска нет: пропуск под непрогретой сценой — тот же рывок, только в ночи
      display: () => (phase.value === "intro" && !loading.value ? "flex" : "none"),
    }),
  )
  // подпись музыки (CC BY, ASSETS.md) — мелко в углу, пока звучит тема вступления
  const credit = UIText("музыка: «Gymnopedie No 1» — Kevin MacLeod (incompetech.com), CC BY 4.0")
    .named("music-credit")
    .style({ fontFamily: body, fontSize: 11, fontWeight: 600, color: "#c6d3ee", opacity: 0 })
  scene.widgets.append(
    UIWidget(credit).style({
      right: "max(comfort-right, 24px)", bottom: "max(comfort-bottom, 14px)",
      display: () => (phase.value === "intro" ? "flex" : "none"),
    }),
  )
  // ── загрузка: пока сцена греется (`loading`), поверх — «Маяк» и дышащий огонёк; потом тает ──
  const glow = UIBox().style({
    width: 14, height: 14, borderRadius: 7, bgColor: GOLD, mt: 22, opacity: 0.6,
    boxShadow: "0 0 18px 6px rgba(255,214,140,0.55)",
  })
  const pulse = glow.animateTo({ opacity: 1, transform: "scale(1.25)", duration: 700, easing: "inOutSine", loop: true })
  const wait = UIText("зажигаем фонарь…").style({
    fontFamily: body, fontSize: 15, fontWeight: 600, color: "#c6d3ee", mt: 14, opacity: 0.85,
  })
  const veil = UIColumn(
    UIText("Маяк").style({ fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 48, color: GOLD }),
    glow,
    wait,
  )
    .named("loading")
    .style({
      flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center",
      // тот же «сказочно-синий», что ночь: светлее к горизонту — переход в проезд без вспышки
      bgGradient: "linear-gradient(to bottom, #0b1838, #1d3566 70%, #3a5a8c)",
    })
  const veiled = signal(true)
  scene.widgets.append(
    UIWidget(veil).style({
      top: 0, left: 0, right: 0, bottom: 0,
      display: () => (veiled.value ? "flex" : "none"),
      // пока тает — касания уже проходят к сцене и кнопкам под ней
      pointerEvents: () => (loading.value ? "all" : "none"),
    }),
  )
  // сцена готова — вуаль тает, название вступления проявляется, пока камера летит над заливом
  let revealed = false
  effect(() => {
    if (loading.value || revealed) return
    revealed = true
    void veil.animateTo({ opacity: 0, duration: 450, easing: "outCubic" }).finished.then(() => {
      veiled.value = false
      pulse.cancel() // бесконечный пульс не крутится под скрытой вуалью
    })
    Timeline()
      .add(plate, { opacity: [0, 0, 1], duration: 1600, easing: "outCubic" })
      .add(name, { opacity: [0, 0, 1], transform: ["translateY(10px)", "translateY(10px)", "translateY(0px)"], duration: 1600, easing: "outCubic" }, { at: 0 })
      .add(skip, { opacity: [0, 0.92], duration: 600 }, { at: 1200 })
      .add(credit, { opacity: [0, 0.6], duration: 600 }, { at: 1400 })
      .play()
  })

  // ── старт: одна фраза поверх плана ночи ──
  const phrase = UIText("Держи телефон перед собой — ты светишь").style({
    fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: () => (portrait.value ? 26 : 30), color: "#f6f1e4",
    textAlign: "center", maxWidth: 720,
  })
  const hint = UIText("коснись, чтобы зажечь фонарь").style({
    fontFamily: body, fontSize: 17, fontWeight: 600, color: GOLD, mt: 16, opacity: 0.9, textAlign: "center",
  })
  // в портрете (предпросмотр, веб) залив режется по бокам — просим повернуть; на телефоне ориентацию держит `app`
  const turn = UIText("поверни телефон боком — залив откроется целиком").named("start-turn").style({
    fontFamily: body, fontSize: 14, fontWeight: 600, color: "#c6d3ee", mt: 12, textAlign: "center",
    display: () => (portrait.value ? "flex" : "none"),
  })
  const record = UIText(() => (best.value > 0 ? `лучшая ночь: спасено ${best.value}` : "")).style({
    fontFamily: body, fontSize: 14, color: "#c6d3ee", mt: 6, textAlign: "center",
  })
  const tap = UIButton(phrase, hint, turn, record)
    .named("start")
    .style({
      flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center",
      pl: () => (portrait.value ? "max(comfort-left, 28px)" : "max(comfort-left, 48px)"),
      pr: () => (portrait.value ? "max(comfort-right, 28px)" : "max(comfort-right, 48px)"),
      // лёгкая виньетка: центр — залив под фразой, края темнее
      bgGradient: "radial-gradient(circle at 50% 45%, rgba(10,20,48,0.38), rgba(6,12,32,0.7))",
    })
    .onClick(() => startNight())

  scene.widgets.append(
    UIWidget(tap).style({
      top: 0, left: 0, right: 0, bottom: 0,
      display: () => (phase.value === "start" ? "flex" : "none"),
    }),
  )
  // фраза проявляется, когда камера встала на план; подсказка — следом и мягко дышит
  let shown = false
  effect(() => {
    if (phase.value !== "start" || shown) return
    shown = true
    Timeline()
      .add(phrase, { opacity: [0, 1], transform: ["translateY(12px)", "translateY(0px)"], duration: 700, easing: "outCubic" })
      .add(hint, { opacity: [0, 0.9], duration: 500 }, { at: 450 })
      .play()
  })
}
