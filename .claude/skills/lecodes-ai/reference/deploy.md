# Выкладка на le.codes и проверка настоящего ИИ

Источники: `docs/api/cli/commands.md` (link, push, publish, releases, secrets, login), `docs/guide/cli.md`,
`docs/guide/publish.md`, `docs/api/runtime/server-functions.md#where-it-runs`, `docs/api/runtime/keys.md`.
Статус на 2026-11-26: логин есть, `link` и `push --publish` проверены (#10), остальное — выжимка из
документации.

## Где ИИ отвечает, а где нет

| где работает приложение | бэкенд | `ai.send` |
|---|---|---|
| `lecodes test`, `lecodes call`, `lecodes render`, `desktop run` | локальный (`.lecodes/test-db` / `.lecodes/db`) | всегда `AiError("unavailable")` |
| `lecodes dev` (QR → телефон, `--web`, `--ios`) | локальный, `.lecodes/db` | всегда `unavailable` |
| превью в редакторе le.codes, ссылка проекта на телефоне | development на le.codes (каждая компиляция деплоит) | работает |
| опубликованное (`https://<handle>.le.codes`, `le.codes/qr/<code>`, viewer) | production на le.codes | работает |
| desktop-сборки | — | ИИ нет вовсе |

У development и production — разные базы и разные входы (`withAuth`): вход в превью ≠ вход в опубликованном.

## Шаги (логин делает ПОЛЬЗОВАТЕЛЬ — агент не логинится и не вводит токены)

> **«Маяк» уже привязан** (проект `cs2lky0e`): `link` не запускать, `push` / `publish` — только из
> `/Users/trum/code/misk/larp-publish` (`CLAUDE.md`, «Параллельные сессии»). Ниже — общий рецепт.

```bash
lecodes login                         # пользователь: откроется браузер, авторизация машины
lecodes link --push -m "ai v1"        # локальная папка → новый проект на le.codes + первый checkpoint
                                      # (--project <uuid> — привязать к существующему; сначала покажет, что изменит)
lecodes secrets push                  # ТОЛЬКО если сервер читает env.* для чужих API; самому ai ключ не нужен
lecodes push -m "…"                   # дальнейшие изменения: один checkpoint, без веток; .env не уходит
lecodes publish -m "demo"             # = кнопка Publish: push + сборка + деплой сервера в production
lecodes releases / releases use 1.2.3 # список релизов / откат (без компиляции)
```

- `link`, `push`, `publish`, `secrets`, `status`, `diff`, `pull` требуют логина. `init`, `dev`, `render`,
  `test`, `compile`, `call` — нет.
- `publish` при изменении схемы БД, удаляющем данные production, спрашивает в терминале; без терминала
  нужен `--allow-destructive`. Смена типа поля на production отклоняется — вводить новое поле с новым именем.
- Первый publish делает проект видимым всем по ссылке (подтверждение в редакторе).
- `.lecodes/` не коммитить (там manifest и курсор push).

## Как убедиться, что ответил настоящий ИИ

1. В коде клиент логирует источник: `[ai] plan source=ai` / `source=fallback reason=<code>`
   (как `askAi` в `templates/main.ts`), сервер — `[ai] planLeg: fallback (<code>)`.
2. Открыть превью в редакторе le.codes (или опубликованную ссылку в браузере / QR в приложении LeCodes),
   сделать действие, которое зовёт ИИ, и посмотреть консоль приложения и консоль сервера.
3. `source=fallback reason=credits|budget` → Data → AI в редакторе: модель, траты за сегодня, лимит.
   `busy` → слишком часто (лимиты — SKILL.md §3).
4. `lecodes call` / `test` не годятся (локальный бэкенд, см. таблицу); CLI-способа вызвать эндпоинт
   задеплоенного бэкенда в документации не найдено.

## Перед демо

- Проверить остаток кредитов и дневной лимит в Data → AI; заготовки — достойные (SKILL.md §3, `busy`).
