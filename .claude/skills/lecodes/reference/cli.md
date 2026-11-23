# CLI lecodes: цикл обратной связи и хосты

Сверено с lecodes-cli 2.14.3. Первоисточник — `lecodes <команда> --help`, полный список —
`docs/api/cli/commands.md`. Формат сценариев — skill `lecodes-flow-tests`.

Главное правило: запускать приложение headless, а не гадать.

## Рендер и тесты

```
lecodes render                         # семантический JSON запущенного UI (структура, текст, имена, значения)
LECODES_YES=1 lecodes render --png shot.png   # пиксели (рендерер и @napi-rs/canvas ставятся при первом запуске)
lecodes render --png card.png --clip card     # ОДИН компонент/область: имя узла или x,y,w,h
lecodes render src/screens/cart.ts     # ОДИН модуль экрана без запуска приложения: любой файл с
                                       # `export default` UIScreen (или (state) => UIScreen —
                                       # ветку выбирает --state <name>). Флаги те же.
lecodes render --script <file>         # прогнать приложение по сценарию
lecodes test                           # все tests/*.flow.json + flow из design/; перед «готово»
npx -y -p typescript tsc --noEmit      # typecheck по .lecodes/types
```

## Нативные хосты

```
lecodes render --desktop --png shot.png       # НАТИВНЫЙ рендер: настоящий Filament 3D + UI + 2D вместе —
                                              # чтобы УВИДЕТЬ 3D-сцену / процедурную геометрию (headless
                                              # пишет 3D как JSON: симуляция, не рисунок). ~6 с на кадр.
                                              # --frames <n> для долгой загрузки.
lecodes render --desktop --view iso --png iso.png   # камера осмотра по ВСЕЙ сцене
                                              # (iso|top|front|side|back [--fov N]) или --camera x,y,z
                                              # --look-at x,y,z; камера приложения не трогается.
                                              # В сценарии: { "view": "iso", "screenshot": "iso.png" }, потом { "view": "off" }
                                              # (или { "camera": "off" } — то же; без off tap/drag/type — ошибка)
lecodes render --desktop --script <file>      # тот же сценарий на НАТИВНОМ хосте (настоящий GPU и hit-test)
lecodes render --sim --script <file>          # БЕЗОКОННЫЙ нативный хост (lecodes-server): настоящие движки,
                                              # без GPU, пикселей и UI hit-test — только expect.log / expect.paint;
                                              # работает на CI и рядом с открытым desktop-окном
lecodes test --desktop                        # файловые flow на нативном хосте (flow из design/ — headless)
lecodes test --sim                            # безоконный двойник: координаты + expect.log / expect.paint
```

Один flow-файл на всех хостах (`lecodes test --<флаг>`); шаг 16 мс фиксирован на headless / sim / desktop:

| хост | флаг | что это | цели | expect |
|---|---|---|---|---|
| headless | (нет) | Bun: рантайм + UI-рендерер + записывающее 3D-ядро (без GPU) | имена или `{ x, y }` | все |
| sim | `--sim` | безоконный нативный сервер: настоящие движки, без пикселей и UI | `{ x, y }`, прямо в сцену | `log`, `paint` |
| desktop | `--desktop` | скрытое desktop-окно: пиксели, GL-материалы, настоящий hit-test | имена или `{ x, y }` | все, кроме `audio` / `toast` |
| web lite | `--lite` | Web Lite в браузере (нужен Playwright); часы браузера — шаг с expect.log ждёт строку | как headless | как headless |
| web | `--web` | веб-плеер (рантайм в wasm) в браузере (Playwright), как `--lite` | как headless, но нет `fill` (tap по полю + `type`) | как headless |
| android | `--android` | LeCodes app на телефоне по adb (`--serial`, `--apk`); системные тапы, экран и часы телефона, app перезапускается на каждый кейс (adb тут нет) | имена | в доке не уточнено |
| ios | `--ios` | LeCodes app в запущенном iOS-симуляторе (`--udid`, `--app`); ввод инжектит само приложение (нужна сборка с этим) | имена | в доке не уточнено |

Headless и desktop дают одинаковый вердикт на одном файле: имена ищутся одинаково, выполняются все
шаги (`hover`, `type`, `fill`, `scroll`, `clip`), семантические expect читают одно и то же дерево.
Только у headless: `expect.audio`, `expect.toast` и вывод `json`. Flow из design/ на любом флаге идут headless. На desktop `type` тапает по полю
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
                                              # Без --time работает до Ctrl+C.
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
