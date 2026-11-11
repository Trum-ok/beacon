# CLI lecodes: цикл обратной связи и хосты

Перенесено из `CLAUDE.md`, который генерирует `lecodes init` (lecodes-cli 2.10.0), с поправками для
этого Мака (см. «Окружение» в `SKILL.md`). Первоисточник — `lecodes <команда> --help`, полный
список — `docs/api/cli/commands.md`. Формат сценариев — `reference/flow-tests.md`.

Главное правило: запускать приложение headless, а не гадать.

## Рендер и тесты

```
lecodes render                         # семантический JSON запущенного UI (структура, текст, имена, значения)
LECODES_YES=1 lecodes render --png shot.png   # пиксели (рендерер и @napi-rs/canvas ставятся при первом запуске;
                                       # флага --yes у render НЕТ — только переменная)
lecodes render --png card.png --clip card     # ОДИН компонент/область: имя узла или x,y,w,h
lecodes render src/screens/cart.ts     # ОДИН модуль экрана без запуска приложения: любой файл с
                                       # `export default` UIScreen (или (state) => UIScreen —
                                       # ветку выбирает --state <name>). Флаги те же.
lecodes render --script <file>         # прогнать приложение по сценарию
lecodes test                           # все tests/*.flow.json + flow из design/; перед «готово»
npx -y -p typescript tsc --noEmit      # typecheck по .lecodes/types (в CLAUDE.md init — bunx; bun тут нет)
```

На этой машине всё это делает одной командой `bash .claude/skills/lecodes/scripts/verify.sh`.

## Нативные хосты (на этом Маке не настроены — см. SKILL.md)

```
lecodes render --desktop --png shot.png       # НАТИВНЫЙ рендер: настоящий Filament 3D + UI + 2D вместе —
                                              # чтобы УВИДЕТЬ 3D-сцену / процедурную геометрию (headless
                                              # пишет 3D как JSON: симуляция, не рисунок). Рендерер
                                              # качается при первом запуске. --frames <n> для долгой загрузки.
lecodes render --desktop --view iso --png iso.png   # камера осмотра по ВСЕЙ сцене
                                              # (iso|top|front|side|back [--fov N]) или --camera x,y,z
                                              # --look-at x,y,z; камера приложения не трогается.
                                              # В сценарии: { "view": "iso", "screenshot": "iso.png" }, потом { "view": "off" }
lecodes render --desktop --script <file>      # тот же сценарий на НАТИВНОМ хосте (настоящий GPU и hit-test)
lecodes render --sim --script <file>          # БЕЗОКОННЫЙ нативный хост (lecodes-server): настоящие движки,
                                              # без GPU, пикселей и UI hit-test — только expect.log / expect.paint;
                                              # работает на CI и рядом с открытым desktop-окном
lecodes test --desktop                        # файловые flow на нативном хосте (flow из design/ — headless)
lecodes test --sim                            # безоконный двойник: координаты + expect.log / expect.paint
```

Один flow-файл, на всех хостах фиксированный шаг 16 мс:

| хост | флаг | что это | цели | expect |
|---|---|---|---|---|
| headless | (нет) | Bun: рантайм + UI-рендерер + записывающее 3D-ядро (без GPU) | имена или `{ x, y }` | все |
| sim | `--sim` | безоконный нативный сервер: настоящие движки, без пикселей и UI | `{ x, y }`, прямо в сцену | `log`, `paint` |
| desktop | `--desktop` | скрытое desktop-окно: пиксели, GL-материалы, настоящий hit-test | имена или `{ x, y }` | все, кроме `audio` / `toast` |

Headless и desktop дают одинаковый вердикт на одном файле: имена ищутся одинаково, выполняются все
шаги (`hover`, `type`, `fill`, `scroll`, `clip`), семантические expect читают одно и то же дерево.
Только у headless: `expect.audio`, `expect.toast` и вывод `json`. На desktop `type` тапает по полю
и дописывает в него. У sim нет UI: только координаты и `expect.log` / `expect.paint`.

## На устройстве

```
lecodes dev                                   # на телефоне с hot reload: QR → приложение LeCodes
lecodes dev --web                             # в браузере
lecodes dev --ios --time 12 --png sim.png     # запущенный iOS-симулятор или iPhone по проводу (Mac + Xcode):
                                              # --udid <id|name>, --app <LeCodesApp.app> — поставить приложение
lecodes dev --android --time 12 --png phone.png   # НАСТОЯЩИЙ телефон по adb (USB): dev-url через adb reverse,
                                              # логи устройства как [device:log], скриншот через 12 с,
                                              # force-stop, exit 1 при падении. --serial <id>, --apk <file>.
                                              # Без --time работает до Ctrl+C. (adb на этом Маке нет.)
```

## Один бэкенд на проект на этой машине

Пока работает `lecodes dev`, остальные команды ходят в ЕГО бэкенд. `render` (headless, `--desktop`,
`--sim`), `desktop run`, `lecodes call` и `lecodes web dev` работают с базой и данными dev-бэкенда
(например, с комнатой, открытой на телефоне), а не открывают `.lecodes/db`.

- `render --fresh` сначала очищает базу.
- `render --script` рядом с dev идёт в реальном времени (без шага `clock`).
- Без запущенного dev команды поднимают бэкенд сами (`call` — на тестовой базе).
- `lecodes test` никогда не берёт бэкенд dev: у него всегда своя база.

## Прочее

```
lecodes compile -o app.js     # бандл в один JS-файл
lecodes design                # доска дизайна экранов (живая спецификация), есть MCP-инструменты
lecodes scene                 # редактор 3D-сцен для .scene.ts, есть MCP-инструменты
lecodes call <file#fn> [args] [--as <name>]   # вызвать серверную функцию из терминала
```
