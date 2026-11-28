// HUD ночи: кнопка паузы и «в гавани N» ненавязчиво в углу, название этапа мягко всплывает при смене;
// меню паузы: «Продолжить» → `continueNight()` → `recenter`, «Новая ночь» → `startNight()`.
import { bus, type Stage } from "../core/events"
import { continueNight, pauseNight, startNight, STAGES } from "../core/night"
import { docked, fleet, flash, nightTime, phase, stage } from "../core/state"

const title = font("lora", { weights: [700], italic: true })
const body = font("nunito")

/** Боковой отступ от края: вырез в горизонтали (`comfort-*`), но не меньше 48 px — под большим пальцем. */
const SIDE_L = "max(comfort-left, 48px)"
const SIDE_R = "max(comfort-right, 48px)"
/** Длина дорожки ночи в плашке «до рассвета», px. */
const TRACK = 116

/** Что всплывает при смене этапа: название и одна строка — какая сила пришла. */
const STAGE_CARD: Record<Stage, [string, string]> = {
  calm: ["Тихий вечер", ""],
  fog: ["Туман", "скалы видны, только пока на них светишь"],
  rain: ["Дождь", "течение сносит тех, кто без света"],
  storm: ["Шторм", "молния на миг покажет весь залив"],
  dawn: ["Светает", "ещё немного — и утро"],
}

/** Карточка этапа и плашка крушения, с часов ночи: появляется за `fadeIn`, держится `hold` / `wreckHold`
 *  на полной яркости, гаснет за `fadeOut`. */
const CARD = { fadeIn: 0.4, hold: 3.6, wreckHold: 3.4, fadeOut: 0.6 }

/** Прозрачность по возрасту `age` (с часов ночи): 0 → 1 → держится `hold` → 0; ступенями по 0,05. */
const fadeK = (age: number, hold: number): number => {
  if (!(age >= 0)) return 0
  const k = age < CARD.fadeIn ? age / CARD.fadeIn : Math.max(0, 1 - (age - CARD.fadeIn - hold) / CARD.fadeOut)
  return Math.round(Math.min(1, k) * 20) / 20
}

/** Погода сейчас — постоянно в плашке ночи: короткое имя и цвет отрезка дорожки. */
const WEATHER_BADGE: Record<Stage, [string, string]> = {
  calm: ["Тихо", "#ffe3a8"],
  fog: ["Туман", "#c9d6ee"],
  rain: ["Дождь", "#8fc3ff"],
  storm: ["Шторм", "#c7a6ff"],
  dawn: ["Светает", "#ffc59a"],
}

/** Виджет HUD поверх сцены. Подключает `src/boot.ts`. */
export const mountHud = (scene: Scene): void => {
  const inNight = () => phase.value === "night" || phase.value === "paused"

  // кнопка паузы — левый верхний угол, круглая, как плашки; касание забирает палец у сцены
  const bar = () => UIBox().style({ width: 4, height: 14, borderRadius: 2, bgColor: "#ffe3a8", mx: 2 })
  const pauseBtn = UIButton(bar(), bar())
    .named("pause")
    .style({
      width: 44, height: 44, borderRadius: 22, bgColor: "rgba(10,20,44,0.8)",
      flexDirection: "row", alignItems: "center", justifyContent: "center", mr: 8,
    })
    .onClick(() => {
      pauseBtn.animateTo({ transform: ["scale(1)", "scale(0.88)", "scale(1)"], duration: 220 })
      pauseNight("menu")
    })
  // разработка и desktop: Escape / P — тоже пауза
  Input.on("keydown", (e) => {
    if (e.code === "Escape" || e.code === "KeyP") pauseNight("menu")
  })

  // «в гавани N» — рядом с паузой, полупрозрачная плашка; касания проходят в сцену
  const harbor = UIWidget(
    UIRow(
      pauseBtn,
      UIText(() => `в гавани ${docked.value}`)
        .named("hud-docked")
        .style({
          fontFamily: body, fontSize: 15, fontWeight: 700, color: "#ffe3a8",
          bgColor: "rgba(10,20,44,0.8)", px: 12, py: 5, borderRadius: 14,
        }),
    ).style({ alignItems: "center" }),
  ).style({
    top: "max(safe-top, 8px)", left: SIDE_L,
    display: () => (phase.value === "night" ? "flex" : "none"),
  })

  // «до рассвета M:SS» — правый верхний угол, напротив «в гавани N»: дорожка ночи от вечера к утру,
  // метки этапов, тёплая точка — где мы сейчас. Касания проходят в сцену
  const dawnAt = STAGES.find((r) => r.stage === "dawn")?.from ?? 160
  // `nightTime` пишется каждый кадр — привязки читают квантованные срезы: секунды до рассвета и пиксель
  // точки на дорожке, они меняются редко
  const secLeft = computed(() => Math.ceil(Math.max(0, dawnAt - nightTime.value)))
  const dotX = computed(() => Math.round(TRACK * Math.min(1, nightTime.value / dawnAt)))
  // во вспышку молнии фон плашек плотнеет — ступенями по 0,05
  const flashK = computed(() => Math.round(Math.min(1, flash.value * 2) * 20) / 20)
  const ticks = STAGES.filter((r) => r.from > 0 && r.from < dawnAt).map((r) =>
    UIBox().style({
      position: "absolute", top: 0, width: 2, height: 6, borderRadius: 1,
      left: Math.round((TRACK * r.from) / dawnAt) - 1, bgColor: "rgba(255,244,220,0.55)",
    }),
  )
  // отрезок текущего этапа — светится цветом погоды, видно, сколько ещё до следующей
  const seg = () => {
    const i = STAGES.findIndex((r) => r.stage === stage.value)
    const from = STAGES[i]?.from ?? 0
    const to = Math.min(dawnAt, STAGES[i + 1]?.from ?? dawnAt)
    return { x: Math.round((TRACK * from) / dawnAt), w: Math.max(0, Math.round((TRACK * (to - from)) / dawnAt)) }
  }
  const color = () => WEATHER_BADGE[stage.value][1]
  const track = UIBox(
    UIBox().style({ position: "absolute", left: 0, top: 2, width: TRACK, height: 2, borderRadius: 1, bgColor: "rgba(242,245,255,0.28)" }),
    UIBox().style({
      position: "absolute", top: 1, height: 4, borderRadius: 2, opacity: 0.55,
      left: () => seg().x, width: () => seg().w, bgColor: color,
    }),
    UIBox().style({ position: "absolute", left: 0, top: 2, height: 2, borderRadius: 1, bgColor: "#ffe3a8", width: () => dotX.value }),
    ...ticks,
    UIBox().style({
      position: "absolute", top: -2, width: 10, height: 10, borderRadius: 5, bgColor: "#ffd27a",
      left: () => dotX.value - 5,
    }),
  ).style({ width: TRACK, height: 6, mt: 5 })
  const weatherName = UIText(() => WEATHER_BADGE[stage.value][0])
    .named("hud-weather")
    .style({ fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 17, color })
  const plaque = UIColumn(
    UIRow(
      weatherName,
      UIText("·").style({ fontFamily: body, fontSize: 15, fontWeight: 700, color: "rgba(255,244,220,0.55)", mx: 6 }),
      UIText(() => {
        const t = secLeft.value
        return t > 0 ? `до рассвета ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}` : "ещё немного — и утро"
      })
        .named("hud-dawn")
        .style({ fontFamily: body, fontSize: 15, fontWeight: 700, color: "#ffe3a8" }),
    ).style({ alignItems: "center" }),
    track,
  ).style({
    alignItems: "flex-end", px: 12, pt: 5, pb: 8, borderRadius: 14,
    // во вспышку молнии фон плотнеет, как у карточки этапа
    bgColor: () => `rgba(10,20,44,${(0.84 + 0.12 * flashK.value).toFixed(2)})`,
  })
  const toDawn = UIWidget(plaque).style({
    top: "max(safe-top, 12px)", right: SIDE_R,
    display: () => (inNight() ? "flex" : "none"),
  })

  // карточка этапа — по центру у самого верха, в небе: не закрывает пятно и полосу кораблей у горизонта.
  // Заголовок — тёплый жёлтый, как «в гавани N»: на сером небе и во вспышке не теряется
  const cardTitle = UIText("").named("hud-stage").style({
    fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 20, color: "#ffe3a8",
  })
  const cardLine = UIText("").style({ fontFamily: body, fontSize: 14, fontWeight: 600, color: "#fff4dc", mt: 0 })
  // видимость — по часам ночи, а не по настенным: покадровый рендер ролика медленнее реального времени,
  // и анимация по `duration` проскакивала бы мимо кадров; в паузе карточка стоит вместе с ночью
  const cardAt = signal(-1)
  const cardK = computed(() => fadeK(nightTime.value - cardAt.value, CARD.hold))
  const card = UIColumn(cardTitle, cardLine).style({
    alignItems: "center", px: 18, py: 5, borderRadius: 14,
    opacity: () => cardK.value,
    // молния заливает небо светом — на время `flash` фон плотнеет, текст не тонет
    bgColor: () => `rgba(10,20,44,${(0.84 + 0.12 * flashK.value).toFixed(2)})`,
  })
  const stageWidget = UIWidget(card).style({
    // по центру свободного неба между «в гавани N» и плашкой ночи — не наползает на них
    top: 8, left: 200, right: 270, alignItems: "center",
    display: () => (phase.value === "night" ? "flex" : "none"),
  })
  bus.on("stage", (s) => {
    // смена погоды — плашка коротко вздрагивает, имя этапа остаётся на виду
    if (s !== "calm") plaque.animateTo({ transform: ["scale(1)", "scale(1.12)", "scale(1)"], duration: 700 })
    const [t, line] = STAGE_CARD[s]
    cardTitle.text = t
    cardLine.text = line
    cardLine.style.display = line ? "flex" : "none"
    cardAt.value = nightTime.value
  })

  // крушение — короткая плашка под карточкой этапа: что случилось понятно и без звука
  const wreckAt = signal(-1)
  const wreckK = computed(() => fadeK(nightTime.value - wreckAt.value, CARD.wreckHold))
  const wreckText = UIText("").named("hud-wreck").style({ fontFamily: body, fontSize: 16, fontWeight: 700, color: "#ffd2b0" })
  const wreckWidget = UIWidget(
    UIRow(
      UIBox().style({ width: 10, height: 10, borderRadius: 5, bgColor: "#ff7a36", mr: 8 }),
      wreckText,
    ).style({
      alignItems: "center", px: 16, py: 6, borderRadius: 14, bgColor: "rgba(40,14,10,0.86)",
      borderWidth: 1, borderColor: "rgba(255,122,54,0.7)",
      opacity: () => wreckK.value,
    }),
  ).style({
    top: 64, left: 160, right: 160, alignItems: "center",
    display: () => (phase.value === "night" && wreckAt.value >= 0 ? "flex" : "none"),
  })
  bus.on("ship", (id, state) => {
    if (state !== "wrecked") return
    const name = fleet.value.find((s) => s.id === id)?.name ?? "Корабль"
    wreckText.text = `«${name}» на камнях — команда в шлюпке`
    wreckAt.value = nightTime.value
  })
  bus.on("night", () => {
    wreckAt.value = -1
  })

  // меню паузы — ночь стоит, залив виден под вуалью: продолжить или начать новую ночь
  const menuBtn = (label: string, primary: boolean) =>
    UIButton(UIText(label).style({ fontFamily: body, fontSize: 18, fontWeight: 700, color: primary ? "#1a2448" : "#ffe3a8" }))
      .style({
        height: 48, px: 28, borderRadius: 24, mx: 8, justifyContent: "center", alignItems: "center",
        bgColor: primary ? "#ffd27a" : "rgba(255,227,168,0.08)",
        borderWidth: primary ? 0 : 2, borderColor: "rgba(255,227,168,0.7)",
      })
  const resume = UIWidget(
    UIColumn(
      UIText("Ночь ждёт").style({ fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 36, color: "#ffe3a8" }),
      UIText(() => `в гавани ${docked.value} · ${WEATHER_BADGE[stage.value][0].toLowerCase()}`).style({
        fontFamily: body, fontSize: 16, fontWeight: 700, color: "rgba(255,244,220,0.7)", mt: 4,
      }),
      UIText("Держи телефон перед собой — продолжим").style({
        fontFamily: body, fontSize: 18, fontWeight: 700, color: "#f2f5ff", mt: 14, textAlign: "center",
      }),
      UIRow(
        menuBtn("Продолжить", true).named("continue").onClick(() => continueNight()),
        menuBtn("Новая ночь", false).named("restart").onClick(() => startNight()),
      ).style({ mt: 22, justifyContent: "center", flexWrap: "wrap" }),
    ).style({
      flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", px: 32,
      bgColor: "rgba(8,16,38,0.72)",
    }),
  ).style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "paused" ? "flex" : "none"),
  })

  scene.widgets.append(harbor)
  scene.widgets.append(toDawn)
  scene.widgets.append(stageWidget)
  scene.widgets.append(wreckWidget)
  scene.widgets.append(resume)
}
