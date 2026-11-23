# Серверные функции, хранение, вход, push-уведомления — выжимка

Подробно: `docs/api/runtime/{server-functions,database,storage,sign-in}.md`, `docs/api/plugins/push.md`.
Мультиплеер и живые обновления (`channel`, `computed`, `watchers`, `ordered`) — `server-functions.md`,
`multiplayer.md`.

## Эндпоинты

```ts
// x.server.ts
export async function f(a: number, b = "") { … }      // эндпоинт `x.server.ts#f`
throw new ApiError(409, "Комната полна")                // → в приложении RpcError(status, message)
request.session                                          // номер устройства (без входа), не секрет
ordered(key, async () => { read; check; write })         // вызовы с одним key — строго по очереди
```

- Аргументы — JSON по позициям, проверяются по типам параметров (400 с путём поля). `Date`, `Map`,
  функции, дженерики в параметрах — ошибка сборки. Результат — JSON без проверки (`Date` → ISO-строка).
- Не-async export функции и константы — server-only: в приложении любое использование → `RpcError` 0.
  Общие константы/типы — в обычном файле, который импортируют обе стороны (как `story.ts`).
- В серверном коде своё множество глобалов: `ApiError`, `request`, `ordered`, `channel`, `computed`,
  `defineDb/model/t`, `ai`, `AiError`, `env`, стандартный JS (`fetch` с `await res.json()`, `crypto`,
  таймеры). Глобалы приложения (`toast`, `UIText`, `Vec3`…) — ошибка сборки (tsc их пропускает).
- Лимиты: вызов ≤ 30 с (ожидание ИИ не считается) → 504; 20 вызовов/с на эндпоинт с устройства → 429.
- Логи сервера: `console.*` → `[server:log]` в терминале `dev` / `call`; на le.codes — консоль сервера.

## Вызов из приложения

| что | когда | API |
|---|---|---|
| `resource(() => load())` | показать данные с сервера: loading / ready / failed | `.value`, `.reload()`, `.close()`, `dataOf`, `failureOf` |
| `action((…) => call(…))` | действие человека с кнопки: `busy`, `error`; никогда не бросает, null при неудаче, повторный вызов во время работы игнорируется | `.busy.value`, `.error.value` (`Failure { message, offline, status?, ai? }`) |
| обычный `await f()` + `catch (e: RpcError)` | фоновые вызовы со своим фоллбэком (ИИ, автосохранение) | `e.status` (0 = нет сети/бэкенда), `e.ai` |

## Хранение: что куда

| нужно | куда | заметки |
|---|---|---|
| настройки, прогресс, дневник одного игрока (MVP) | `signal(x).stored("key")` | JSON в `localStorage`; присваивать новый массив/объект, мутация на месте не сохраняется |
| то же вручную | `localStorage.setItem/getItem/removeItem` | только строки; нет `clear()`; маленькое (весь стор перезаписывается) |
| токен, PIN | `secureStorage` | шифрует ОС |
| общее между устройствами/игроками, видно серверу | `defineDb({ Model })` в `*.server.ts` | `model({ f: t.string() … })`, `db.model.where().select()`, `insert`, `upsert`, `$transaction` |
| аккаунты | `defineDb({ User, … }).withAuth({ model: "User" })` | `db.auth.signUpWithPassword / signInWithPassword / signOut`, `db.auth.user()`, `requireUser()` → 401 |
| данные устройства без аккаунта на сервере | `t.one("Session")` + `db.auth.sessionId` | см. sign-in.md#guests |

- Сохранять в момент изменения, не в обработчике `pause` (на iOS/Android кадры сразу останавливаются).
- Модель пользователя: все поля `.optional()` или `.default()`; паролей/почты в ней нет — их хранит платформа.
- Локально вход по email: код печатается в терминале `dev`, `000000` подходит к любому email.
- Базы: `dev` → `.lecodes/db` (сохраняется; `render --fresh` очищает), `test` → пустая на каждый кейс,
  `call` → тестовая (`--reset` чистит), le.codes → development и production раздельно.
- Чаты ИИ (`ai.createChat`) хранятся в БД проекта → нужен `defineDb(…)` (хотя бы `defineDb({})`).

## Push-уведомления (`pushChannel`) — коротко

```ts
export const campReadyPushChannel = pushChannel<{ leg: number }>()          // *.server.ts
await campReadyPushChannel.send(user, { title: "Привал", data: { leg } })  // сервер
campReadyPushChannel.onTap(({ data }) => …)                                // приложение
```
Нужны вход (`withAuth`: устройства пользователя — те, где он вошёл), `"plugins": { "push": "*" }` в
`app.json` и проект с identity на le.codes (опубликованный или ссылка проекта из `lecodes dev`). В
вебе, desktop и headless-тестах push нет. Для хакатонного MVP почти наверняка не нужно.
