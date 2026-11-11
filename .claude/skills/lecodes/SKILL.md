---
name: lecodes
description: Работа в проекте LeCodes (le.codes): папка с main.ts на глобальных объектах SDK без импортов (UIScreen, UIText, signal, Scene2D, Scene…), с .lecodes/ и tests/*.flow.json, управляется CLI `lecodes`. Использовать при создании, изменении, тестировании и отладке такого приложения (UI-приложение, 2D/3D-игра, бэкенд на *.server.ts, мультиплеер), при старте нового через `lecodes init` и при любом упоминании lecodes / le.codes / LeCodes. Здесь — особенности этой машины, цикл проверки, локальная копия документации и агент lecodes-docs.
---

# LeCodes — рабочие заметки для этой машины

Всё, что нужно для работы с LeCodes: особенности этой машины, проверка «готово», правила SDK,
документация и уже найденные грабли. `CLAUDE.md` проекта описывает сам проект, а не инструмент.

Справочники рядом (читать, когда нужно, а не заранее):
- `reference/flow-tests.md` — ПОЛНЫЙ формат `tests/*.flow.json`: действия, expect, `save`/`${…}`,
  `clock`, несколько `clients`, `call`, fixtures, боты, `pick`, тестируемость. **Прочитать перед
  тем, как писать или чинить flow-тест.**
- `reference/cli.md` — команды `render` / `test` / `dev`, хосты headless / `--sim` / `--desktop`
  (таблица возможностей), «один бэкенд на проект», устройства.

Все пути ниже — от корня проекта (папка с `main.ts` и `.lecodes/`).

## Окружение (macOS, проверено 2026-11-10, lecodes-cli 2.10.0)

- **Нет bun.** В `CLAUDE.md`, который пишет `lecodes init`, указано `bunx -p typescript tsc --noEmit` — вместо этого
  `npx -y -p typescript tsc --noEmit` (≈6 с, после первого запуска из кэша).
- **У `render` нет флага `--yes`** (пишет «not an option»). Для установки опциональных пакетов
  при первом запуске — переменная `LECODES_YES=1` (`verify.sh` ставит её сам).
- Первый `render` после свежей установки может упасть по таймауту 15 с, пока ставятся пакеты, —
  просто запустить ещё раз.
- Headless `render` / `test` работают и быстрые (< 2 с). PNG смотреть инструментом Read.
- **`render --desktop` (настоящие 3D-пиксели) на этом Маке НЕ настроен**: в CLI есть ветка для
  macOS, но `~/.lecodes/renderer` пуст → `ENOENT … desktop-1.1.0`. `lecodes desktop update`
  скачивает хост (сначала спросить пользователя — это загрузка). Пока не работает, 3D
  проверяется только через headless JSON + `expect.log`, так что без нужды 3D не брать.
- `--sim` (оконный нативный хост без GPU) на этом Маке не проверялся.
- iOS: Xcode стоит, симуляторы есть (ни один не запущен). `lecodes dev --ios` нужен установленный
  в симулятор LeCodes app (`--app <LeCodesApp.app>`) — не проверено. `adb` нет (Android нет).
- Проект по умолчанию не git-репозиторий → `git init` + первый коммит в начале.

Если что-то из этого изменилось — обновить этот раздел.

## Старт проекта

1. `lecodes init <dir>` (локально, без логина) → `cd` туда → `git init && git add -A && git commit -m init`.
2. Перенести подготовку: скопировать `.claude/skills/` и `.claude/agents/` из
   `/Users/trum/code/misk/larp/.claude/` в новый проект (`.claude/settings.json` init создаёт сам).
3. `lecodes init` пишет длинный `CLAUDE.md` про CLI и flow-тесты — его содержимое уже есть в этом
   skill (`reference/`). Заменить его коротким описанием проекта (образец — `CLAUDE.md` в
   `/Users/trum/code/misk/larp/`). init идемпотентен: существующий `CLAUDE.md` не перезаписывает.
   `ls .lecodes/types` (нет → `lecodes update`).
4. Выбрать трек и прочитать его стартовые страницы ДО проектирования (см. «Документация»):
   UI-приложение → `guide/ui/*`; игра → сначала `api/cookbook/project-architecture.md`;
   бэкенд / мультиплеер → `api/runtime/server-functions.md`, `database.md`, `multiplayer.md`.

## «Готово» = verify зелёный + картинка просмотрена глазами

```bash
bash .claude/skills/lecodes/scripts/verify.sh                   # tsc + lecodes test + tests/.shots/verify.png
bash .claude/skills/lecodes/scripts/verify.sh --no-png counter  # только часть flow, без PNG
```

Потом открыть `tests/.shots/verify.png` (или `lecodes render --png x.png --clip <name>` для
изменённой части). Каждой новой фиче — свой `tests/<фича>.flow.json`; упавший шаг оставляет
`tests/.artifacts/<flow>/failure.{json,png}` — читать их, а не гадать. После каждого зелёного
verify — коммит (дешёвый откат на хакатоне).

## Документация: локальная копия + агент lecodes-docs

- `.claude/skills/lecodes/docs/` — все страницы документации в markdown (`api/<область>/<страница>.md`,
  `guide/…`, `api/cookbook/…`, `api/cli/…`). Начинать с `docs/INDEX.md` (строка на страницу с
  описанием). Искать `grep -rn` по папке, а не ходить в сеть. Дата копии — `docs/VERSION`.
- Обновить (например, вечером накануне хакатона или после `lecodes update`):
  `python3 -I .claude/skills/lecodes/scripts/update-docs.py`
- Точные сигнатуры — `.lecodes/types/` (`global.d.ts` + `types/<область>/`).
- **Всё, что сложнее одного быстрого grep, — агенту `lecodes-docs`** (Haiku, только чтение):
  дать конкретный вопрос («как спрайт в Scene2D получает тап и как это проверить в тесте»), он
  вернёт сигнатуры, минимальный пример и ловушки со ссылками на страницы. Целые страницы не
  попадают в основной контекст. Несколько независимых вопросов — несколько агентов параллельно.
- Строится целое (игра, враги, толпа персонажей, нативный плагин)? **Сначала рецепт из
  `docs/api/cookbook/`** — до проектирования структуры: там раскладка файлов, скелет каждой части,
  способ проверки и уже оплаченные грабли. Для любой игры больше одного файла —
  `api/cookbook/project-architecture.md`.
- В сети (если локальной копии не хватает): карта `https://le.codes/llms.txt`, страницы
  `https://le.codes/docs/api/<область>/<страница>.md` и `https://le.codes/docs/guide/<страница>.md`.
  Только `.md`: HTML-адреса — JS-приложение и отдают пустую оболочку.
- «Умеет ли LeCodes X?» — сначала `docs/api/index.md` → `## Not available` (нет keep-awake,
  локальных уведомлений, TTS, `Intl` на Android, даты только en/ru …). API не выдумывать.

## Правила, без которых ломается сборка или тесты

- SDK — глобальные объекты, никогда не импортируются. npm-пакетов нет (`Unknown library "x"`).
  Импорты — только относительные файлы проекта (`.json` импортируется как данные). Каждый файл
  должен быть достижим из `main.ts`: файл, который никто не импортирует, считается кандидатом в
  точку входа.
- `.lecodes/` (типы и курсор push) генерируется и в git не коммитится.
- Нет top-level `await` — оборачивать: `const main = async () => {…}; main()`.
- Файлы проекта — через `asset('path')`; отсутствующий asset = ошибка компиляции.
- Подробно про тестируемость и формат тестов — `reference/flow-tests.md`. Коротко:
  всё, что трогают тесты, именовать: `.named("login")`; КОРЕНЬ каждого экрана называть id экрана
  (его читает `expect.screen`). Визуальные состояния — через `$class` в стилях, проверять
  через `expect.paint`.
- HUD поверх 3D `Scene` = `scene.widgets(UIWidget(...))`, никогда не `UIScreen` (открытие экрана
  закрывает сцену).
- Состояние игры без UI: `console.log("[evt] …")` + `expect.log`. Время в игре дискретное:
  шаги `frames` / `key`+`ms`, никаких sleep.
- Тапы по 2D-спрайтам: спрайт кликабелен только с `Shape2D` + `Physics2D` / `Trigger2D` /
  `CharacterController2D`. В headless 2D-вид без размера → `worldX/worldY` тапа неверные и тап
  попадает не в тот узел (`api/2d/scene2d.md#scene-level-pointer-events`). Логику держать
  проверяемой через `expect.log`, а тапы по координатам — `--sim` / `--desktop`.
- Бэкенд (`*.server.ts`): `lecodes test` поднимает его с пустой БД на каждый кейс; тестировать
  несколькими `clients`, а не fixtures. Пока работает `lecodes dev`, `render`/`call` ходят в ЕГО бэкенд.
- Секреты: `env.NAME` (задаются `lecodes secrets`, нужен логин) — ключи в код не писать.

## Тактика на хакатоне

- Сначала вертикальный срез: один экран / одна механика работает от начала до конца и покрыта
  flow-тестом, потом расширять.
- `main.ts` тонкий; файл на экран / систему. Токены дизайна — в одном модуле `theme`.
- Для демо: `lecodes dev` (QR → LeCodes app на телефоне, hot reload) или `lecodes dev --web`.
- Перед «готово» и перед коммитом — verify.sh зелёный.

## Найденные грабли

(Дописывать сюда на репетициях и на хакатоне: симптом → причина → решение, одной строкой.)

- `render --yes` → «not an option»: использовать `LECODES_YES=1`.
- `bunx: command not found` в строке typecheck из CLAUDE.md: использовать `npx -y -p typescript`.
- `render --desktop` → `ENOENT ~/.lecodes/renderer/desktop-1.1.0`: хост не скачан (см. «Окружение»).
- Тап по 2D-спрайту в headless-тесте не срабатывает / попадает не туда: см. правило про 2D-тапы.
