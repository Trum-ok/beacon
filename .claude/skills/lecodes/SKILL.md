---
name: lecodes
description: Проект LeCodes (le.codes): main.ts на глобальных объектах SDK без импортов (UIScreen, signal, Scene2D, Scene…), .lecodes/, tests/*.flow.json, CLI `lecodes`. Грузить при создании, изменении, тестировании и отладке такого приложения, `lecodes init` и любом упоминании lecodes / le.codes. Ядро: окружение, verify.sh, правила SDK, доки, карта скиллов.
---

# LeCodes — ядро

Темы — в скиллах (грузить только нужный): `lecodes-flow-tests`, `lecodes-3d`, `lecodes-assets`,
`lecodes-ai`, `lecodes-device`. Рядом: `reference/cli.md` — `render` / `test` / `dev`, хосты,
«один бэкенд на проект»; `reference/new-project.md` — старт нового проекта (`lecodes init`).
Все пути — от корня проекта (папка с `main.ts` и `.lecodes/`).

## Окружение (macOS, проверено 2026-11-28, lecodes-cli 2.14.8, доки — 2.14.8)

- Обновить всё (CLI, desktop-хост, matc, типы, пиры): `LECODES_YES=1 lecodes update`; версия — `lecodes --version`.
- `tsconfig.json` и `.lecodes/types/` пишет CLI — руками не править. После свежего `git clone` или в
  новом ворктри `.lecodes/` нет: `lecodes update` (verify.sh делает сам); привязать checkout к проекту
  на le.codes — `lecodes link --project <uuid>` (логин, делает пользователь).
- **Нет bun.** Typecheck — `npx -y -p typescript tsc --noEmit` (не `bunx` из шаблона init).
- **У `render` нет флага `--yes`** — только `LECODES_YES=1` (verify.sh ставит сам).
- Headless `render` / `test` < 2 с, PNG смотреть Read. `render --desktop` (хост 2.2.8) — настоящие
  3D-пиксели, ~10 с на запуск; `render --sim` тоже работает. Когда какой и как снимать пачкой —
  `lecodes-3d`, «Какой рендер». `lecodes assets` установлен.
- **Логин в le.codes есть** (токен в `~/.lecodes/config.json`; аккаунт сменён 2026-11-29). Проект `cs2lky0e`
  «Маяк» в команде rezo (`mum3sunb`): `https://cs2lky0e.le.codes`, QR — `le.codes/qr/cs2lky0e` (прошлые
  `lr52rs10` на старом аккаунте и личный `foao5911` больше не обновляются). Привязка (manifest) — только в
  `/Users/trum/code/misk/larp-publish`, `push` / `publish` — только оттуда (`CLAUDE.md`, «Параллельные
  сессии»). Локально `ai.send` по-прежнему всегда `unavailable`.
- Нет KTX-Software (`toktx`/`ktx`): `assets … --ktx2` и `terrain-pack` без `--png` падают (exit 2); в brew нет — .pkg с github.com/KhronosGroup/KTX-Software/releases, ставит пользователь.
- `cmgen` (для `assets sky`) скачан.
- `ffmpeg` без libvorbis («Encoder not found» для .ogg): `-c:a vorbis -strict -2 -ac 2` или MP3.
- iOS-симулятор есть (LeCodes app в него не ставился), `adb` и `blender` нет — запуск на устройствах: skill `lecodes-device`.

Если что-то изменилось — обновить этот раздел.

## «Готово» = verify зелёный + картинка просмотрена глазами

```bash
bash .claude/skills/lecodes/scripts/verify.sh                   # tsc + все flow + tests/.shots/verify.png (~17 с)
bash .claude/skills/lecodes/scripts/verify.sh --changed         # только flow задетых областей (tests/areas.txt)
bash .claude/skills/lecodes/scripts/verify.sh --3d              # кадр через render --desktop (3D); с --changed тоже
bash .claude/skills/lecodes/scripts/verify.sh --no-png <flow>    # только эти flow, одним процессом, без PNG
```

- **Лестница прогонов** — от узкого к широкому, следующую ступень только после зелёной:
  1. итерация (правка → проверка) — `verify.sh --no-png <свой flow>`: один flow, без кадра;
  2. перед коммитом — `verify.sh --changed`; `--3d` — один раз, если менялась сцена;
  3. полный `verify.sh` — оркестратор на сведённом дереве и `land.sh` перед пушем, не в ветке.
     Зелёный полный прогон на чистом дереве пишет отметку (`.lecodes/verify-green`: хеш дерева +
     headless/desktop); `land.sh` вызывает `verify.sh --skip-if-green` и на том же дереве не
     повторяет. Отдельный полный прогон «перед land.sh» не нужен: land сделает его сам.
  Полный прогон в ветке «на всякий случай» и повтор после красного без правки — главные потери
  времени сессий (каждый четвёртый прогон падал, бывало 20 прогонов за сессию).
- `--changed` берёт diff от `origin/master` плюс незакоммиченное и мапит пути на flow по
  `tests/areas.txt` (свой `tests/X.flow.json` → X сам; файл из `src/` не в карте → все flow; ничего из
  `src/` и `tests/` — только tsc). Новый flow — дописать в карту к своим областям.
- Полный прогон: flow в 2 параллельных процесса (серверные — `SERVER_FLOWS` в verify.sh — в одном, они
  делят `.lecodes/test-db`), tsc и кадр — фоном. В 3 процесса flow, ждущие ответа бэкенда, иногда не
  успевают — не поднимать.
- **Очередь на машину**: одновременно идут не больше 2 тяжёлых прогонов из всех сессий — verify и
  `lq.sh` (`VERIFY_SLOTS`), остальные печатают «очередь lecodes: занято 2 из 2 (кто держит), жду слот»
  и ждут — это не зависание. Слоты — `~/.cache/larp-lecodes/verify-slots/` (`scripts/slot.sh`), слот
  умершего процесса забирается сам. **`VERIFY_SLOTS=0` не ставить**, чтобы «проскочить»: очередь
  стоит, только если слот держит повисший процесс, а его lq.sh/verify теперь убивают сами (ниже);
  обход возвращает своп на всю машину.
- **Прямой `lecodes render` / `lecodes test` — только через очередь**:
  `bash .claude/skills/lecodes/scripts/lq.sh lecodes render …` (тот же вызов с префиксом). Голый вызов
  отклоняет хук `.claude/hooks/lecodes-queue.py`. Долгий рендер в очереди — `run_in_background` или
  timeout побольше. Что lq.sh делает сверх очереди:
  - перед `render --desktop` сам зовёт `lecodes-3d/scripts/desktop-shaders.sh` — без этого вода
    (`water.mat`) роняет desktop-хост на Mac (skill `lecodes-3d`, § 1);
  - **CLI 2.14.8 после фатальной ошибки рендера не выходит**: печатает `[crash] SIGSEGV …` /
    `✗ The renderer exited with code …` и висит на 0% CPU (локальный бэкенд держит процесс; точно —
    с `--script`), держа слот очереди всех сессий. lq.sh видит такую строку и через 5 с убивает дерево —
    код 3 и «✗ lq.sh: фатальная ошибка lecodes выше…». Чинить причину в выводе выше, не перезапускать
    вслепую;
  - больше `LQ_TIMEOUT` (900 с) — убивает, код 124.
- **Лёгкие прогоны verify** (`--no-png`, ≤ 3 flow) — в своём пуле слотов (`VERIFY_LIGHT_SLOTS`, 2), не
  стоят за полными; «только tsc» — без очереди; tsc стартует до ожидания слота.
  Зависший test или кадр внутри verify убивается через `VERIFY_TIMEOUT` (600 с), а после фатальной
  строки CLI (см. lq.sh выше) — через 5 с; шаг красный.
- **После красного сначала прочитать причину** (хвост вывода, `failure.{json,png}`), не перезапускать
  вслепую; после правки — снова только упавший flow (`--no-png <flow>`), а не весь набор. Кадры упавшего шага: `tests/.artifacts/<flow>/`, в полном и `--changed` прогоне —
  `tests/.artifacts/{server,p1}/<flow>/` (путь печатается).
- В свежем ворктри `.lecodes/types` берутся из кэша `~/.cache/larp-lecodes/<версия CLI>/`, при
  промахе — `lecodes update --local --no-cli --no-shells` (~2 с, как в CI) и кэш заполняется.

Потом открыть `tests/.shots/verify.png`. `lecodes test` не проверяет типы, а `tsc` не ловит
недопустимый T в `ai.send<T>` — поэтому нужны оба (verify). Каждой фиче — свой
`tests/<фича>.flow.json`; упавший шаг оставляет `failure.{json,png}` — читать их, а не гадать. Коммит — после
зелёного `--changed`.

## Документация

- `docs/INDEX.md` (строка на страницу) → `grep -rn --exclude=llms.txt` по `.claude/skills/lecodes/docs/`; целое (игра, враги, плагин) — сначала `docs/api/cookbook/`; «умеет ли X?» — `docs/api/index.md` → `## Not available`. API не выдумывать.
- Сигнатуры — `.lecodes/types/` (`global.d.ts` + `types/<область>/`). В свежем ворктри их нет до первого
  `verify.sh`; не брать `../../../.lecodes/types` (основной checkout, может быть другая версия) — запустить
  verify или читать `~/.cache/larp-lecodes/<версия CLI>/types/`. Копия доков от `docs/VERSION`; отстала от
  `lecodes --version` — `python3 -I .claude/skills/lecodes/scripts/update-docs.py`.
- Готовые ответы на частые поиски: 3D (перф рендера, экран↔мир, меши, материалы) — `lecodes-3d`
  `reference/api-map.md`; тайминг шагов flow — `lecodes-flow-tests`; UI-анимация — `reference/ui-animation.md`.
- **Третий grep по одному вопросу — стоп, вопрос агенту `lecodes-docs`** (один вопрос на вызов, независимые —
  параллельно): сессии без него тратили по 17–29 поисков на одну тему.

## Правила, без которых ломается сборка или тесты

- SDK — глобальные объекты, никогда не импортируются. npm-пакетов нет (`Unknown library "x"`).
  Импорты — только относительные файлы проекта (`.json` — как данные). Каждый файл достижим из
  `main.ts`: файл, который никто не импортирует, считается кандидатом в точку входа.
- `.lecodes/` генерируется и в git не коммитится.
- Нет top-level `await` — `const main = async () => {…}; main()`.
- Файлы проекта — через `asset('path')`; отсутствующий asset = ошибка компиляции.
- Тестируемость: всё, что трогают тесты, — `.named("…")`; корень экрана называть id экрана.
  Подробно — skill `lecodes-flow-tests`.
- HUD поверх 3D `Scene` = `scene.widgets(UIWidget(...))`, никогда не `UIScreen` (экран закрывает сцену).
- Состояние без UI: `console.log("[evt] …")` + `expect.log`. Время дискретное: `frames` / `key`+`ms`
  / `clock`, никаких sleep.
- Тапы по 2D-спрайтам: кликабелен только с `Shape2D` + `Physics2D` / `Trigger2D` /
  `CharacterController2D`; в headless координаты тапа в 2D ненадёжны — логику проверять через
  `expect.log`, тапы по координатам — `--sim` / `--desktop`.
- Секреты: `env.NAME` (`lecodes secrets`, нужен логин) — ключи в код не писать.

## Тактика на хакатоне

- Сначала вертикальный срез: одна механика работает от начала до конца и покрыта flow-тестом.
- `main.ts` тонкий; файл на экран / систему; токены дизайна — в одном модуле `theme`.

## Найденные грабли (общие; тематические — в своих скиллах)

Симптом → причина → решение, одной строкой. Дописывать на репетициях и на хакатоне.

- `lecodes update` → `peers ✗ … ERESOLVE … @napi-rs/canvas`: в `~/.lecodes/peers` закреплён старый
  canvas → `npm install --prefix ~/.lecodes/peers "@napi-rs/canvas@^1.2.0" <url headless из ошибки>`,
  потом `lecodes update` ещё раз.
- Посреди flow перестают приходить промисы и UI (`expect node` не находит появившийся узел, ответ
  `ai`/таймер не логируется), хотя `[evt]` идут → где-то крутится `animateTo({ loop: true })` у скрытого
  виджета → `anim.cancel()`, когда он больше не виден (загрузочный экран «Маяка», 2026-11-28).
- Первый `render` после свежей установки может упасть по таймауту — запустить ещё раз (verify.sh ждёт 45 с).
- `lecodes status` в git-ворктри показывает `added /.git` → там `.git` — файл, а не папка → `.git` в
  `.lecodesignore`.
- В ворктри `compile` / `test` / `render` гоняют main.ts и tests/ ОСНОВНОГО checkout («No such test …
  looked in /…/larp/tests» или чужой экран): CLI ищет корень вверх по `.lecodes/manifest.json`, а ворктри
  лежат внутри основного checkout → привязанный manifest — только в `larp-publish`; в ворктри первым
  запустить verify.sh — он кладёт заглушку без uuid.
