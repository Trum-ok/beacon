// HUD ночи: «в гавани N» ненавязчиво в углу, название этапа мягко всплывает при смене;
// экран «продолжить» на паузе (касание → `continueNight()` → `recenter`).
import { bus, type Stage } from "../core/events"
import { continueNight } from "../core/night"
import { docked, flash, phase } from "../core/state"

const title = font("lora", { weights: [700], italic: true })
const body = font("nunito")

/** Боковой отступ от края: вырез в горизонтали (`comfort-*`), но не меньше 48 px — под большим пальцем. */
const SIDE_L = "max(comfort-left, 48px)"

/** Что всплывает при смене этапа: название и одна строка — какая сила пришла. */
const STAGE_CARD: Record<Stage, [string, string]> = {
  calm: ["Тихий вечер", "наклони телефон — луч поведёт корабль"],
  fog: ["Туман", "скалы видны, только пока на них светишь"],
  rain: ["Дождь", "течение сносит тех, кто без света"],
  storm: ["Шторм", "молния на миг покажет весь залив"],
  dawn: ["Светает", "ещё немного — и утро"],
}

/** Виджет HUD поверх сцены. Подключает `src/boot.ts`. */
export const mountHud = (scene: Scene): void => {
  const inNight = () => phase.value === "night" || phase.value === "paused"

  // «в гавани N» — левый верхний угол, полупрозрачная плашка; касания проходят в сцену
  const harbor = UIWidget(
    UIText(() => `в гавани ${docked.value}`)
      .named("hud-docked")
      .style({
        fontFamily: body, fontSize: 15, fontWeight: 700, color: "#ffe3a8",
        bgColor: "rgba(10,20,44,0.45)", px: 12, py: 5, borderRadius: 14,
      }),
  ).style({
    top: "max(safe-top, 12px)", left: SIDE_L,
    display: () => (inNight() ? "flex" : "none"),
  })

  // карточка этапа — по центру у самого верха, в небе: не закрывает пятно и полосу кораблей у горизонта.
  // Заголовок — тёплый жёлтый, как «в гавани N»: на сером небе и во вспышке не теряется
  const cardTitle = UIText("").named("hud-stage").style({
    fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 20, color: "#ffe3a8",
  })
  const cardLine = UIText("").style({ fontFamily: body, fontSize: 14, fontWeight: 600, color: "#fff4dc", mt: 0 })
  const card = UIColumn(cardTitle, cardLine).style({
    alignItems: "center", opacity: 0, px: 18, py: 5, borderRadius: 14,
    // молния заливает небо светом — на время `flash` фон плотнеет, текст не тонет
    bgColor: () => `rgba(10,20,44,${(0.58 + 0.34 * Math.min(1, flash.value * 2)).toFixed(2)})`,
  })
  const stageWidget = UIWidget(card).style({
    top: 8, left: 0, right: 0, alignItems: "center",
    display: () => (phase.value === "night" ? "flex" : "none"),
  })
  bus.on("stage", (s) => {
    const [t, line] = STAGE_CARD[s]
    cardTitle.text = t
    cardLine.text = line
    card.animateTo({ opacity: [0, 1, 1, 1, 0], transform: ["translateY(8px)", "translateY(0px)", "translateY(0px)", "translateY(0px)", "translateY(-6px)"], duration: 3600 })
  })

  // «продолжить» на паузе — весь экран, одно касание
  const resume = UIWidget(
    UIButton(
      UIText("Ночь ждёт").style({ fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 36, color: "#ffe3a8" }),
      UIText("Держи телефон перед собой и коснись — продолжим").style({
        fontFamily: body, fontSize: 20, fontWeight: 700, color: "#f2f5ff", mt: 10, textAlign: "center",
      }),
    )
      .named("continue")
      .style({
        flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", px: 32,
        bgColor: "rgba(8,16,38,0.72)",
      })
      .onClick(() => continueNight()),
  ).style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "paused" ? "flex" : "none"),
  })

  scene.widgets.append(harbor)
  scene.widgets.append(stageWidget)
  scene.widgets.append(resume)
}
