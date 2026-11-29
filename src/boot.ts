// Единственное место, где собирается приложение: сцена, системы, слушатели.
// Новая система области — одна строка здесь; остальное — в файле области.
// Порядок систем в кадре — как в цепочке `.system(…)` ниже (часы первыми). Исключение — рукоять (Crank):
// её регистрирует сам `mountCrank` (`ui/crank.ts`).
import { installDawnNotes } from "./ai/dawn"
import { installSound } from "./audio/sound"
import { Clock } from "./core/clock"
import { evt } from "./core/events"
import { Night } from "./core/night"
import { installHaptics } from "./device/haptics"
import { Input } from "./device/input"
import { installLifecycle } from "./device/lifecycle"
import { installTorch } from "./device/torch"
import { Bay } from "./scene/bay"
import { Breakers } from "./scene/breakers"
import { Beam } from "./scene/beam"
import { BeamMotes } from "./scene/beam-motes"
import { Finale } from "./scene/finale"
import { Flare, flareMark } from "./scene/flare"
import { Glass } from "./scene/glass"
import { Gulls } from "./scene/gulls"
import { HarborLife } from "./scene/harbor-life"
import { Horizon } from "./scene/horizon"
import { Intro } from "./scene/intro"
import { Marks } from "./scene/marks"
import { NotesWall } from "./scene/notes-wall"
import { SeaLife } from "./scene/sea-life"
import { SheepFlock } from "./scene/sheep"
import { Ships } from "./scene/ships"
import { Village } from "./scene/village"
import { Weather } from "./scene/weather"
import { createWorld, Framing } from "./scene/world"
import { mountCoach } from "./ui/coach"
import { mountCrank } from "./ui/crank"
import { mountDawn } from "./ui/dawn"
import { mountFlare } from "./ui/flare"
import { mountHud } from "./ui/hud"
import { mountStart } from "./ui/start"
import "./ui/theme" // тема «Лоция»: шрифт Yanone для всего UI (#131)
import { VIDEO } from "./core/video"
import { onKeyDown } from "./device/keys"

/** Только ролик (`VIDEO.quiet`): F7 снимает все виджеты поверх сцены и возвращает их в том же порядке. */
const videoUiKey = (scene: Scene): void => {
  let off: UIWidget[] | null = null
  onKeyDown((code) => {
    if (code === "F8") {
      VIDEO.outside = !VIDEO.outside
      evt("video", "outside", VIDEO.outside ? "on" : "off")
      return
    }
    if (code !== "F7") return
    if (off) {
      scene.widgets.append(...off)
      off = null
      evt("video", "ui", "on")
    } else {
      off = scene.widgets.list
      scene.widgets.remove(...off)
      evt("video", "ui", "off")
    }
  })
}

export const boot = (): void => {
  // Приложение горизонтальное: телефон держат боком. Desktop и headless вызов игнорируют —
  // там вьюпорт задают тесты и verify.sh (844×390).
  app.setOrientation("landscape")
  // 120-герцовые экраны иначе рисуют 120 кадров/с: греются к шторму без видимой пользы (#93).
  device.setFrameRate(60)
  const scene = createWorld()
    .system(Clock) // игровые часы — первыми в кадре
    .system(Framing) // размер экрана → `viewport`, fov под аспект
    .system(Intro) // проезд камеры к фонарной комнате (`phase` = `intro`)
    .system(Finale) // пролёт рассвета к пейзажу с маяком (`phase` = `dawn`)
    .system(Night) // дуга ночи: этап, погода, молнии, рассвет → `core/state.ts`
    .system(Input) // наклон / палец / сценарий → `spot`
    .system(Bay) // скалы по сиду и гавань
    .system(Ships) // корабли идут к пятну → `fleet`
    .system(Flare) // сигнальная ракета крушения → `flareMark`
    .system(Village) // деревня на берегу: окна по спасённым, отклик на луч, дым, рассвет
    .system(SheepFlock) // овечки на рассвете: выходят к домикам, пасутся у маяка
    .system(HarborLife) // лодки у берега, флаг и сети по ветру, огни фарватера
    .system(Horizon) // дальние огни на горизонте, звёзды, облака
    .system(Marks) // где на экране цели подсказок → `marks`
    .system(Glass) // стекло фонарной: дождь заливает, мах протирает → `glass` (до луча)
    .system(Beam) // луч и пятно по `spot`, `lamp` и `glass`
    .system(BeamMotes) // взвесь в луче: тёплые пылинки в конусе (тихо, туман)
    .system(Weather) // дождь, волна, молнии по `weather` и `flash`
    .system(Breakers) // прибой: гребни накатывают на ближний берег и мысы, рушатся в пену
    .system(Gulls) // чайки над заливом по этапу, отзываются на луч, садятся на поручень
    .system(SeaLife) // редкие сцены вдали: кит, фонтан, дельфины
    .system(NotesWall) // стена записок прошлых ночей в фонарной комнате

  // слушатели и виджеты — после систем, которые они слушают
  installSound(scene) // разблокировка звука первым касанием, тишина при сворачивании
  installHaptics() // вибрация на события шины
  installTorch() // фонарик телефона: вспышка на ответ сигналу и молнию
  installDawnNotes() // рассвет → записки ИИ или фоллбэк → `dawnNotes`
  installLifecycle() // pause / resume → ночь встаёт / «продолжить»
  mountHud(scene)
  mountFlare(scene, flareMark) // подпись у звезды ракеты крушения
  mountCoach(scene) // немые подсказки первой ночи → `coach`
  mountCrank(scene)
  mountDawn(scene)
  mountStart(scene) // последним — поверх остальных
  if (VIDEO.quiet) videoUiKey(scene) // ролик: F7 — UI снять / вернуть (пролёты камерой)
  scene.open()
  evt("boot")
}
