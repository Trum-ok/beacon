<!-- https://le.codes/docs/api/plugins/push.md -->
# Push notifications

A push notification reaches the user's phone while the app is closed: your server sends it, le.codes
relays it to Apple's and Google's services, the OS shows it. The app's backend sends one with a **push
channel** — an export of a `*.server.ts` file that types both sides, addressed the way a
[channel](https://le.codes/docs/api/runtime/server-functions.md#channels) is: to a signed-in user, to a group, or to
everyone subscribed. A reminder at a set time with no server is a local notification, scheduled on the
device ([notifications](https://le.codes/docs/api/runtime/notifications.md)), a short message inside the running app is
[`toast()`](https://le.codes/docs/api/runtime/misc.md#show-a-short-message-toast), and the number on the app icon's badge
comes only with a push ([badge](#the-number-on-the-app-icon-badge)).

**Pick by whom the notification is for:**

| the task | the channel | the app | the server |
|---|---|---|---|
| a notification to a signed-in user (a chat message, their order) | [`pushChannel().groupByUser()`](#to-a-signed-in-user-groupbyuser) | `subscribe()` after the sign-in | `send(user, …)` |
| a notification without sign-in: an order by its number, a topic, a room | [`pushChannel().groupBy(fn)`](#to-a-group-without-sign-in-groupby) | `subscribe(…)` | `send(group, …)` |
| news for everyone who asked for them; mailings from the push console | [`pushChannel()`](#to-everyone-subscribed-pushchannel) | `subscribe()` | `send(…)` |
| the push console's campaigns alone, no server code | none | [`Push.register()`](#campaigns-without-a-channel-pushregister) | — |

Three rules hold for all of them:

1. **A device hears a channel from its `subscribe()` to its `unsubscribe()`** — every kind of channel
   alike. `subscribe()` is where the OS asks the permission (once per installation) and it answers
   whether notifications are on: `true`, or `false` when the person refused or the host has none.
   Nothing is asked by itself, and a channel nobody subscribed to reaches nobody. A project with push
   channels never calls `Push.register()`.
2. **A notification is heard by its channel's handlers** (`onTap`, `onMessage`), and by no other.
   One sent outside a channel (a console campaign to all devices, a push key) goes to
   `Push.addEventListener`.
3. **A group is not a secret, and `subscribe` comes from the app.** When a device must not hear a
   group that is not its own, check it in the channel's `groupBy` / `authorize` — or use
   `groupByUser()`, where the server decides.

**Platforms:** iOS and Android; not on desktop, the web, the web player or in headless tests — there a
handler is recorded and never called, `subscribe()` answers `false`, and `Push.supported` is `false`.

Every recipe needs `"plugins": { "push": "*" }` in `app.json` ([below](#add-push-to-the-app-appjson)).

## To a signed-in user: `groupByUser()`

```ts
// pushes.server.ts — one export, both sides
export const messagePushChannel = pushChannel<{ chatId: number }>().groupByUser()

// chat.server.ts
export async function sendMessage(chatId: number, text: string) {
  const me = await db.auth.requireUser().select({ id: true, name: true })
  const chat = await db.chat.where({ id: chatId }).select({ peer: { id: true } }).first()
  await db.message.insert({ chat: { id: chatId }, author: me, text })
  await messagePushChannel.send(chat.peer, { title: me.name, body: text, data: { chatId } })
}

// the app
import { messagePushChannel } from "./pushes.server"

messagePushChannel.onTap(({ data }) => Router.push(ChatScreen(data.chatId)))   // top level of main.ts — the tap that started the app too

async function signIn(email: string, password: string) {
  await login(email, password)
  await messagePushChannel.subscribe()      // this device, for the user just signed in — the OS asks the permission here
  Router.replace(ChatsScreen())
}
```

The project needs [sign-in](https://le.codes/docs/api/runtime/sign-in.md): `send(user, …)` reaches the devices that user is
signed in on **and** subscribed from.

```ts
await welcomePushChannel.send(user, { title: "Welcome!" })                    // one user
await digestPushChannel.send([1, 2, 3], { title: "3 new posts", badge: 3 })   // several, by id
const { sent } = await messagePushChannel.send(chat.peer, { title: "Ann", data: { chatId } })
```

`user` is a user id or a row that has one — what `db.auth.requireUser().select({ id: true })` answers, a
relation of a row — or a list of either. `send` reaches every device the user is signed in on and
answers how many: a user with no subscribed device is `0`, not an error.

- **`subscribe()`** (app, no arguments) is called **after the sign-in** — before it the server refuses
  (`RpcError`, 401). It registers the device — the permission dialog, once per installation — and
  subscribes it for the signed-in user; `true` when subscribed, `false` when the person refused
  notifications or the host has none. Once is enough: the subscription is kept on the device's
  session, across launches. Call it right after `login()`, or later, at a moment that explains itself
  (a screen of your own before the system dialog, a «Turn notifications on» button): a device that
  refused is never asked again by the OS (the app's page in the system settings turns it back on —
  `permissions.openSettings()`).
- **`unsubscribe()`** (app) — this device hears the channel no more: a switch in the app's settings.
  The user's other devices are not touched. Signed out, it is refused like `subscribe()` (401): a
  sign-out has ended the notifications already.
- **A sign-out ends it by itself**, whatever the app did: the device is left on a guest session, which
  no `send` reaches. The same user signing in again on the device finds the subscription; another
  user starts with none.
- A user signed in on three devices is reached on the ones that subscribed.

The user id is never asserted by the device: the session token is the proof. A setting for the whole
account («no digests, on any device») is a field of your user model, read before `send`.

::: note Note
the device's address is the session's secret, like its token: a project never reads it
(`db.auth.sessions` leaves it out), and an app should not show or send it anywhere.
:::

## To a group, without sign-in: `groupBy`

```ts
// pushes.server.ts
export const orderPushChannel = pushChannel<{ orderId: number }>()
  .groupBy((orderId: number) => orderId)        // what the app passes to subscribe → the group

// orders.server.ts
export async function markReady(orderId: number) {
  await db.order.update(orderId, { status: "ready" })
  await orderPushChannel.send(orderId, { title: "Your order is ready", data: { orderId } })
}

// the app — at the moment the user asks to be told
import { orderPushChannel } from "./pushes.server"

UIButton(UIText("Tell me when it is ready")).onClick(async () => {
  const on = await orderPushChannel.subscribe(order.id)     // the OS asks the permission here, the first time
  if (!on) toast("Notifications are off for this app")
})
orderPushChannel.onTap(({ data }) => Router.push(OrderScreen(data.orderId)))   // top level of main.ts
```

No sign-in and no database are needed: the device subscribes, and the subscription is kept by
le.codes beside the device — it outlives the app's run and ends with `unsubscribe(...)`.

- **`subscribe(...args)`** (app) registers the device — the permission dialog, once per installation —
  and puts it in the group `groupBy` answers for those arguments. It resolves `true` when subscribed,
  `false` when this device gets no notifications: the person refused them, or the host has none
  (desktop, the web, a local url of `lecodes dev`). `false` is no error, and it changes nothing on the
  server: what the device was subscribed to stays. It **rejects** (`RpcError`) when the server
  refused — the status `authorize` / `groupBy` threw, 400 for arguments of the wrong type — or was
  not reached (status 0). Calling it again is harmless — no second dialog, the same subscription. Call it where the
  person asked for the notifications, not at the app's start: a dialog with no reason is refused, and
  the OS never asks twice.
- A person who turned notifications off in the phone's settings later is not unsubscribed: the phone
  stops showing them, and shows them again when allowed — nothing to call.
- **`unsubscribe(...args)`** (app) takes the device out of that group.
- **`groupBy(fn)`** runs on the server at every `subscribe`, with `request` and `db.auth` as in an
  endpoint. Its parameters are what the app passes, checked against their types (400 on a mismatch),
  so each needs a type. A group is a string or a number. Throw an `ApiError` to refuse.
- **`authorize(fn)`** runs before it and only decides who may subscribe.
- **`send(group, message)`** (server) reaches the devices subscribed to that group now and answers
  `{ sent }`, how many it went to — `{ sent: 0 }` when none, not an error. Up to 5000 devices per `send`.
- **`send` does not fail the endpoint that calls it.** When le.codes refused or was not reached (the
  owner's plan has no pushes, the relay is down), the reason is written to the server console and
  `send` answers what did go — `{ sent: 0 }` — so a stored message is never lost to its
  notification: no `try` around it. It throws only for a mistake in the code: no title, a channel
  that is not exported, `groupByUser()` on a database without sign-in.

A device holds up to 200 subscriptions. One that stops existing (the app removed, the token gone)
takes its subscriptions with it.

## To everyone subscribed: `pushChannel()`

```ts
// pushes.server.ts
export const newsPushChannel = pushChannel()

// news.server.ts
export async function publishNews(title: string, body: string) {
  await newsPushChannel.send({ title, body })
}

// the app
import { newsPushChannel } from "./pushes.server"

UIButton(UIText("Tell me about news")).onClick(() => newsPushChannel.subscribe())
```

A channel without `groupBy` has one audience: every device that called `subscribe()`. `subscribe`,
`unsubscribe` and `authorize` are as [above](#to-a-group-without-sign-in-groupby), without arguments.

**The push console sends to the same subscribers.** In the project's push console (the editor →
Push) a campaign's audience can be a channel — every subscriber of it, or one group of a channel
with `groupBy` — and that notification arrives through the channel, in its `onTap`. The console
offers only the channels **without a `Data` type** — it has nothing to fill `data` with — so a
channel declared `pushChannel<{ … }>()` cannot be picked there, with or without groups. A channel
meant for the console carries no data: route its taps by the notification's `url`. So a mailing needs
one line on the server (`export const newsPushChannel = pushChannel()`), one `subscribe()` in the
app, and no `send` in the code at all.

## On the screen at once, and a notification when the app is closed

A chat message, a new post, an order's status: the open app should show it the moment it happens, and
a closed one should get a notification. That is two channels with the same audience — a
[channel](https://le.codes/docs/api/runtime/server-functions.md#channels) for the open app, a push channel for the closed
one — and the server tells both:

```ts
// chat.server.ts
export const messagesChannel = channel<Message>().groupByUser()                       // the open app: the message itself
export const messagePushChannel = pushChannel<{ chatId: number }>().groupByUser()     // the closed app: a notification

export async function sendMessage(chatId: number, text: string) {
  const me = await db.auth.requireUser().select({ id: true, name: true })
  const chat = await db.chat.where({ id: chatId }).select({ peer: { id: true } }).first()
  const message = await db.message.insert({ chat: { id: chatId }, author: me, text })
  messagesChannel.publish(chat.peer, message)
  await messagePushChannel.send(chat.peer, { title: me.name, body: text, data: { chatId } })
  return message
}
```

```ts
// the app
let live: ChannelSubscription | undefined
const openChat = signal<number | null>(null)

// the chat screen: the message appears as it is written
UIScreen(/* … */)
  .onOpen(() => { openChat.value = chatId; live = messagesChannel.subscribe((m) => { messages.value = [...messages.value, m] }) })
  .onClose(() => { openChat.value = null; live?.close() })

// top level of main.ts
messagePushChannel.onTap(({ data }) => Router.push(ChatScreen(data.chatId)))
messagePushChannel.onMessage(({ data, title }) => { if (data.chatId !== openChat.peek()) toast(title) })
```

- **The push channel alone is not enough for the open app.** A notification travels through Apple's
  and Google's services — late by seconds, best effort — carries a title and 2 KB of data rather than
  your object, needs the person's permission, and does not exist on desktop and the web. The channel
  has none of that.
- **Both go out every time; the app decides what shows.** Do not skip the `send` because the person
  is online — they may be at a laptop with the phone in a pocket. With an `onMessage` handler the OS
  shows no banner while this app is in the foreground, and the handler shows what fits: nothing when
  that chat is on the screen (the channel already drew the message), a toast otherwise.
- **The same pair with groups:** `channel<Post>().groupBy(byTopic)` and
  `pushChannel<{ … }>().groupBy(byTopic)` with one function for both, so a topic means the same in
  each.

## Campaigns without a channel: `Push.register()`

A project that wants only the console's campaigns to every device, and has no push channel, registers
the device itself, at a moment of its choosing:

```ts
UIButton(UIText("Turn notifications on")).onClick(() => {
  if (Push.supported) Push.register().catch(() => toast("Notifications are off for this app"))
})
Push.addEventListener("tap", ({ url }) => { /* a campaign's link, the app's to open */ })
```

Such a notification has no channel: `Push.addEventListener` hears it. A project with a push channel
does not need this — its `subscribe()` registers the device, and a campaign «to all devices» reaches
it too.

## A switch in the app's settings

The channel delivers; what the settings screen shows is the app's own state: a stored signal that
changes only when the person presses the switch. `subscribe()` answers whether it took:

```ts
const newsOn = signal(false).stored("myApp.newsOn")       // the person's choice, kept on the device

async function toggleNews() {
  if (newsOn.value) { await newsPushChannel.unsubscribe(); newsOn.value = false }
  else newsOn.value = await newsPushChannel.subscribe()   // false: no notifications on this device
}
```

- **Nothing is asked at the app's start.** The subscription is kept by le.codes; calling
  `subscribe()` again at every launch to "check" would turn the switch off on a host without push
  (desktop, the web) and whenever notifications are off in the phone's settings — and they come
  back by themselves once allowed, with the switch still saying off.
- **Notifications turned off in the phone's settings** do not change the switches. When the settings
  screen opens, ask the permission's state and say so beside them:
  `if (await permissions.query("notifications") === "denied")` → «Notifications are off for this
  app» with a button for `permissions.openSettings()`.
- **`subscribe()` answered `false`:** the same query tells why — `"denied"` is a refusal (offer the
  phone's settings), anything else is a host without push (nothing to offer).
- **A channel with groups** is the same, one stored value per group, or a stored list
  (`topicPushChannel.subscribe("sales")`).
- **A channel by user** needs the sign-in first — `subscribe()` before it is refused (401). Keep its
  switch on by default and subscribe right after the sign-in when it is on:
  `if (messagesOn.value) messagesOn.value = await messagePushChannel.subscribe()`; show the switch
  to a signed-in user only.

## A push channel: `pushChannel<Data>()` {#push-channel}

```ts
export const newsPushChannel = pushChannel()                                   // title and body alone
export const orderPushChannel = pushChannel<{ orderId: number }>().groupBy((orderId: number) => orderId)
export const messagePushChannel = pushChannel<{ chatId: number }>().groupByUser()
```

A push channel is an export of a `*.server.ts` file, named `somethingPushChannel` by convention. Its
type parameter is the shape of `data`, what the notification carries for the app: a JSON object, up
to 2 KB. In the app the import is the same name with `subscribe` / `onTap` / `onMessage`; `send`
there is a compile error (`a push channel's send … the app listens`), like `publish` on a channel.

```ts
pushChannel<Data>()                          // server: export it from a *.server.ts
  .authorize(() => void)                     // who may subscribe
  .groupBy((...args) => string | number)     // which group a subscribing device is in
  .groupByUser()                             // instead of both: to a signed-in user

ch.send(message)                             // server: to every subscribed device
ch.send(group, message)                      //         with groupBy — to that group
ch.send(user | users, message)               //         with groupByUser — to the user's devices
                                             //         each: Promise<{ sent: number }>
ch.subscribe(...args): Promise<boolean>      // app: this device hears the channel; true = notifications are on
ch.unsubscribe(...args): Promise<void>       // app
ch.onTap(handler): ChannelSubscription       // app: { close() }
ch.onMessage(handler): ChannelSubscription   // app

type PushMessage<Data> = { title: string, body?: string, url?: string, badge?: number, data: Data }   // `data?` when Data is undefined
type PushNotification<Data> = PushMessage<Data> & { channel: string }
```

| field | what it is |
|---|---|
| `title` | required, up to 200 characters |
| `body` | the second line, up to 1000 characters |
| `data` | your JSON object, up to 2048 characters serialized — the channel's type |
| `url` | a link the app opens itself in `onTap` (nothing opens by itself), up to 1000 characters |
| `badge` | the number on the app icon ([badge](#the-number-on-the-app-icon-badge)) |

`send` needs no request: a timer or a channel hook may send too. Sending needs a Pro or Business plan
of the project's owner (without it `send` answers `{ sent: 0 }` and the server console says why);
subscribing does not.
Under `lecodes dev` the backend sends and keeps subscriptions through your own login when the folder
is a linked project; a project standing alone, or no login, sends nothing and says so once in the
console.

## The user taps a notification: `onTap`

```ts
orderPushChannel.onTap(({ data, url }) => {
  Router.push(OrderScreen(data.orderId))      // or route by url, if the app has deep-link routes: open it yourself
})
```

One handler covers every tap: while the app ran (in the foreground or the background), and the tap
that **started** the app — that notification is replayed into the first handler of its channel,
after the top-level code ran (`Router.init(...)` below the handler is fine). Write it at the top
level of `main.ts`; it lives for the run (`close()` ends it). A notification's `url` is for the app
to open: it does not arrive as the app's `"url"` event and does not change `app.launchUrl`.

A notification is heard once, by the handlers of its channel. One sent outside a channel (a console
campaign to all devices, a push key, `lecodes pn send`) goes to `Push.addEventListener` instead.

## A notification arrives while the app is open: `onMessage`

```ts
const inbox = signal<string[]>([])
newsPushChannel.onMessage(({ title, body }) => {
  inbox.value = [title, ...inbox.value]
  toast(body ? `${title}: ${body}` : title)
})
```

While the app is in the foreground, a notification of a channel **with** an `onMessage` handler is the
app's to show: the OS shows no banner, the handler gets it. A channel **without** one gets the
system banner, as if the app were closed, and a tap on it is `onTap`. So an app that only routes
taps loses nothing.

## What a notification carries

```ts
interface PushNotification<Data> {
  channel: string           // the channel's id — what the handlers were matched by
  title: string
  body?: string
  url?: string              // a deep link for the app to open in onTap
  data: Data                // the channel's type (absent for pushChannel() without one)
  badge?: number            // the number it set on the app icon
}
```

## The number on the app icon badge

The app cannot set or clear its icon's badge itself; a notification sets it: send `badge`. iOS shows
the number (`badge: 0` clears it); on Android it is the notification's number, shown where the
launcher supports badges. A notification that arrives while the app is open sets nothing: its `badge`
comes in the `onMessage` notification.

## Add push to the app: `app.json`

Push comes from the `push` plugin: list it in the project's `app.json` — `"plugins": { "push": "*" }`.
The list is one for every platform (the bundle's `// plugins:` header): a plugin it does not name is
not there in a shell built from the project, and the compile warns when the app has push channels
and the list lacks `push`. The le.codes viewer app registers every first-party plugin whatever the
list says.

## Where push works: a project with its identity

A notification is addressed to a project, so the phone must know which project it runs:

- **the le.codes viewer app** (iOS, Android): a published project opened from its QR code or link, and
  the project link of `lecodes dev` (`le.codes/qr/dev/<uuid>/…`). A bundle fetched from a local url of
  `lecodes dev` carries no project identity: the device cannot register there (`subscribe()` answers
  `false`, the backend's `send` finds no device). In the iOS App Clip (a project opened from a QR code without the app installed)
  registering ends `"unavailable"` after about 15 s — it has no push entitlement.
- **an app built with `lecodes app`** that lists the plugin: the same code, for a project that exists
  on le.codes. Delivery is scoped to apps Letary publishes — the relay signs for `com.letary.*` iOS
  bundle ids with Letary's APNs key and for Android packages of the le.codes Firebase project (the
  shell's `google-services.json`); any other app's registration rejects `"unavailable"`.

Desktop, the web, the web player and headless tests have no push: handlers are recorded and never
called; `send` on the server finds no web device.

## Without a backend on le.codes: `Push`, a push key and your own server {#without-a-backend}

A project whose server is somewhere else has no push channels: it uses the plugin's own object and
the relay's send route. The
app registers the device and gets its **address**; the app hands the address to your server in a
request your server authenticates; your server keeps the addresses of each of its users and sends to
them with a project push key. The notifications arrive as events on `Push`.

```ts
Push.supported: boolean                  // did this host register the push service?
Push.getStatus(): Promise<PushStatus>      // never prompts
Push.register(): Promise<{ address: string }>   // the OS dialog the first time
Push.unregister(): Promise<void>           // this device stops receiving
Push.addEventListener("tap" | "message", (payload: PushPayload) => void)   // notifications sent outside a channel
Push.removeEventListener(event, callback)

interface PushStatus { permission: "granted" | "denied" | "prompt", registered: boolean, address?: string }
interface PushPayload { channel?: string, title: string, body?: string, url?: string, data?: Record<string, any>, badge?: number }
```

```ts
if (Push.supported) {
  Push.register()                                               // rejects "denied" | "unavailable"
    .then(({ address }) => myApi.post("/me/push-address", { address }))   // your own, signed-in request
    .catch(e => console.log("no push:", e.message))
  Push.addEventListener("tap", p => console.log("tapped", p.title, p.data))        // the one that started the app too
  Push.addEventListener("message", p => toast(p.title))                            // arrived while the app is open
}
```

`register()` rejects `"denied"` (the user said no) or `"unavailable"` (no project identity, no device
token). `addEventListener("tap")` hears the notification that started the app as well.

**Whose device it is, is your server's to know.** The relay knows devices by their addresses and
nothing else: there is no way to tag a device with a user id from the app, because a device could
then claim any id and receive another user's notifications. Your server learns an address only in a
request it has authenticated, stores it for that user (a user has one per device), forgets it when
the user signs out, and drops one the relay no longer knows (the `404` below, or `reason:
"disabled"` in `failed`).

The send is one HTTP request to the relay, authorized by a project push key (`lecodes_pk_…`, minted
once by `lecodes pn keys new "prod server" --env` or the project's settings → **Push notifications**,
owner only, shown once); `to` is up to 500 addresses; the answer is
`{ sent, failed: [{ address, reason }] }`, and an unknown or foreign address rejects the whole request
(404 `unknown_addresses` naming them, nothing sent):

```sh
curl -X POST https://le.codes/api/projects/<projectUuid>/push/send \
  -H "Authorization: Bearer $LECODES_PUSH_KEY" -H "Content-Type: application/json" \
  -d '{"title":"Order shipped","body":"Arrives Friday","to":["pa_abc"],"data":{"orderId":"42"}}'
```

While developing, the CLI sends on your login, with no key, from the project folder:

```sh
lecodes pn devices                                        # did the phone register? (address, platform)
lecodes pn send --title "Hi" --to pa_abc --badge 3        # to one address
```

A notification sent this way has no channel: it reaches `Push.addEventListener`, not a push
channel's handlers.

## See also

- [Server functions](https://le.codes/docs/api/runtime/server-functions.md) — endpoints, channels, where the backend runs
- [Sign-in](https://le.codes/docs/api/runtime/sign-in.md) — sessions and users: what a device's notifications hang on
- [app](https://le.codes/docs/api/runtime/app.md) — `app.launchUrl` + the `"url"` event (deep links, which a notification's `url` is not)
- [Toast](https://le.codes/docs/api/runtime/misc.md) — a short message inside the running app
- [Permissions](https://le.codes/docs/api/runtime/permissions.md) — `permissions.openSettings()`
- [Conventions — host gating](https://le.codes/docs/api/conventions.md#host-gating-features-that-can-be-absent)
