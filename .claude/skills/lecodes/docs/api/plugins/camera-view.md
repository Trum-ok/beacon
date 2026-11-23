<!-- https://le.codes/docs/api/plugins/camera-view.md -->
# CameraView

The device camera inside the app: a live preview and still photos, each a JPEG
[`File`](https://le.codes/docs/api/runtime/network.md#file). A camera that fills the screen is a `CameraView`, a
destination with its controls over it; a preview that is a part of a screen — a viewfinder in a
card — is a `UICameraNode`, a box of the screen's layout. A photo the user already has in the
library comes from `openFilePicker({ accept: 'image/*' })` ([Files & share](https://le.codes/docs/api/runtime/files-share.md)).

- take a photo with the camera
- open a full-screen camera with a shutter and a close button
- show a live camera preview inside a card on a screen
- switch between the front and the back camera for a selfie
- show, upload or share the photo just taken
- offer the camera only on devices that have one
- send the user to the settings when the camera permission was denied

**Platforms:** iOS, Android, the web and the web player (https or localhost only); not on the desktop — check `CameraView.supported`. The preview inside a screen (`UICameraNode`): iOS, Android and the web (Web Lite, https or localhost); not in the web player — check `UICameraNode.supported`.

## At a glance

```ts
const camera = CameraView()                                   // the back camera
const photos = UIRow().style({ gap: 8, flexWrap: 'wrap' })

camera.widgets(                                               // the controls, over the preview
  UIWidget(UIButton(UIText('Close')).style({ bgColor: '#00000080', p: 10, borderRadius: 20 })
    .onClick(() => Router.pop())).style({ top: 'safe-top', left: 16 }),
  UIWidget(UIButton(UIText('Shoot')).style({ bgColor: '#00000080', p: 16, borderRadius: 32 })
    .onClick(async () => {
      try {
        const photo = await camera.takePhoto()                // a JPEG File
        Router.pop()                                          // back to the home screen
        photos.append(UIImage(photo).style({ width: 96, height: 128, borderRadius: 8 }))
      } catch (e) { toast(e.message) }                        // "failed": no frame yet
    })).style({ bottom: 'safe-bottom', left: 0, right: 0, alignItems: 'center' }),
)

Router.init(UIScreen(
  CameraView.supported
    ? UIButton(UIText('Take a photo')).onClick(async () => {
        try { await Router.push(camera) }                     // asks for the permission, then shows it
        catch (e) { toast(e.message) }                        // denied, or another screen came first
      })
    : UIText('No camera on this device'),
  photos,
).style({ p: 16, pt: 'safe-top', gap: 12 }))
```

## Add the camera to the app: `app.json`

The camera is a plugin: list it in the project's `app.json`, or it is not there — in a shell
built from the project, on the web and in the web player alike, where `CameraView.supported` is
then `false`. The compile warns about a camera the app uses and does not list.

```json
{ "plugins": { "camera": "*" } }
```

`lecodes app plugin add camera` writes the same entry. A shell built from the project takes the
camera permission from the plugin (`NSCameraUsageDescription` on iOS, `CAMERA` on Android). The
le.codes viewer app has the camera whatever the list says.

## Full-screen camera with a shutter: `Router.push`

A camera that fills the screen is a destination of its own, as a screen is: `CameraView()` with
its controls — a shutter, a close button, a flip — in `.widgets(...)`, pushed with
`Router.push(camera)`; the [At a glance](#at-a-glance) is the whole flow. A preview that is a part
of a screen is a `UICameraNode` ([inside a screen](#camera-inside-a-screen-uicameranode)).

```ts
CameraView(options?: { facingMode?: 'front' | 'back' }): CameraView   // default 'back'
camera.widgets(...widgets: UIWidget[]): CameraView   // the controls, laid out over the preview
Router.push(camera): Promise<void>                    // asks for the permission, then shows the preview
Router.pop(): void                                    // back: the preview leaves
camera.onOpen(cb) / camera.onClose(cb)                // shown / left (popped or covered)
camera.open(opts?: { transition }): Promise<void>     // the same without the Router: replaces what is shown
camera.close(opts?: { transition }): void             // after open(): leaves nothing on screen
```

- `Router.push(camera)` asks for the camera permission while the current screen stays visible,
  then shows the preview. It rejects, and nothing is pushed, when the permission is denied, the
  host has no camera view or another navigation came first — catch it.
- Back: a close button in the widgets calls `Router.pop()`; the system's back pops the camera
  too, as any pushed destination. The same `CameraView()` can be pushed again after a pop.
- The widgets show while the camera is the destination on screen, positioned in its whole box:
  `top: 'safe-top'` and `bottom: 'safe-bottom'` keep them clear of the notch and the home bar.
- `camera.open()` shows the camera without the Router, in place of what is shown; its
  `camera.close()` then leaves nothing on screen, and `Router.restore()` brings the router's
  screen back. With the Router, go back with `Router.pop()`, never `close()`.

## Camera inside a screen: `UICameraNode`

A preview that is a part of a screen — a viewfinder in a card, beside a form — is a
`UICameraNode`: a node of the screen's layout, a box among its children like a `UIImage`, with the
live preview in it. Its buttons are ordinary children next to it. A camera that fills the screen
with controls over it stays a `CameraView` pushed as a destination; the node has no `open`,
`onBack` or `widgets`.

```ts
// app.json: "plugins": { "camera": "*" }
const viewfinder = UICameraNode().style({ height: 300, borderRadius: 16 })   // a box of the layout: its styles size it
const shot = UIColumn()

UIScreen(
  UICameraNode.supported
    ? UIColumn(
        viewfinder,                                           // the live preview, in the card
        UIRow(
          UIButton(UIText('Flip')).onClick(() => {
            viewfinder.facingMode = viewfinder.facingMode === 'back' ? 'front' : 'back'   // switches the preview
          }),
          UIButton(UIText('Capture')).onClick(() => viewfinder.takePhoto().then(
            photo => shot.setContent([UIImage(photo).style({ height: 160, borderRadius: 8 })]),
            e => toast(e.message))),
        ).style({ gap: 8 }),
      ).style({ p: 12, gap: 8, borderRadius: 16, bgColor: '#1c1c1e' })
    : UIText('No camera on this device'),
  shot,
).style({ p: 16, pt: 'safe-top', gap: 12 }).open()
```

```ts
UICameraNode.supported: boolean                                  // static — iOS, Android, Web Lite; false in the web player, desktop, headless
UICameraNode(options?: { facingMode?: 'front' | 'back' }): UICameraNode   // default 'back'

node.facingMode = 'front'                                        // live: a write switches the preview
node.setFacingMode(mode: 'front' | 'back'): Promise<void>        // the same write, settled once the host has it
node.takePhoto(): Promise<File>                                  // a JPEG File; rejects with "failed" without a frame
node.onError(cb: (e: { message: string }) => void)               // the permission denied, no camera of that facing, …
```

- The node asks for the camera permission itself, when its preview is about to start — right after
  it is first shown, the system dialog over the screen. Denied, `onError` hears `The camera
  permission was denied` (with no handler the message goes to `console.error`), the box shows no
  picture and `takePhoto()` rejects. To ask at a moment of your choosing — the tap that leads to the
  screen — call `permissions.request('camera')` before building the node: a granted permission
  shows no dialog.
- It is placed like any element: give it a `height`, or `flexGrow: 1` in a column, and
  `borderRadius` rounds the preview (the node clips: `overflow: 'hidden'` is its default). The
  preview fills the box, cropped, never stretched; a photo is the camera's whole frame, not the part
  the box shows.
- `facingMode` answers what was written last, `setFacingMode`'s included: nothing else switches
  the camera.

::: note Note
on the web (Web Lite) the node is a `<video>` over `getUserMedia` in its box, the same
preview as the fullscreen `CameraView`'s: the permission is the browser's own prompt when the
preview starts, a refusal is `onError`, `takePhoto` is the current frame as a JPEG. In the web
player, on desktop and in headless tests the node is an empty box of its size and
`UICameraNode.supported` is `false` (building one there warns once) — branch on it as above. A
`CameraView` is never a part of a screen: handed to one as a child it is reported and skipped — a
preview in a screen is a `UICameraNode`.
:::

## Front or back camera (selfie): `setFacingMode`

A selfie takes the front camera: create the view with `CameraView({ facingMode: 'front' })`, or
switch a preview on screen with `setFacingMode`.

```ts
CameraView({ facingMode: 'front' | 'back' })                 // the camera it starts on; default 'back'
camera.setFacingMode(mode: 'front' | 'back'): Promise<void>  // switch the preview on screen
```

```ts
let facing: CameraFacing = 'front'
const camera = CameraView({ facingMode: facing })             // a selfie camera
camera.widgets(
  UIWidget(UIButton(UIText('Close')).onClick(() => Router.pop())).style({ top: 'safe-top', left: 16 }),
  UIWidget(UIButton(UIText('Flip')).onClick(() => {
    const next = facing === 'front' ? 'back' : 'front'
    camera.setFacingMode(next).then(() => { facing = next }, e => toast(e.message))   // switch the preview
  })).style({ top: 'safe-top', right: 16 }),
)

Router.init(UIScreen(UIButton(UIText('Selfie')).onClick(async () => {
  try { await Router.push(camera) } catch (e) { toast(e.message) }
})))
```

`setFacingMode` switches a preview that is on screen; to start on the front camera, pass
`facingMode` when you create the view.

## Show, upload or share the photo: `takePhoto()`

`takePhoto()` resolves with the current frame as a JPEG [`File`](https://le.codes/docs/api/runtime/network.md#file)
named `image.jpg` — a handle to bytes the host holds in memory; nothing saves it to the photo
library. Hand it to what takes a `File`: `UIImage(photo)` shows it, a
[`FormData`](https://le.codes/docs/api/runtime/network.md#upload-a-photo-or-a-file-formdata) part uploads it,
`share(photo)` opens the OS share sheet (where the user can save it), `Texture2D.load(photo)`
makes a 2D texture, and a server function keeps it on the project's backend
([Stored files](https://le.codes/docs/api/runtime/stored-files.md)).

```ts
camera.takePhoto(): Promise<File>   // rejects with "failed" when the camera has no frame to give
```

```ts
const camera = CameraView()
const send = async (photo: File) => {
  Router.pop()
  const form = new FormData()
  form.append('photo', photo)                                 // a file part named image.jpg
  const res = await fetch('https://api.example.com/photos', { method: 'POST', body: form })
  toast(res.status === 200 ? 'Sent' : `Upload failed: ${res.status}`)
}
camera.widgets(UIWidget(
  UIButton(UIText('Send')).onClick(() => camera.takePhoto().then(send, e => toast(e.message))),
  UIButton(UIText('Share')).onClick(() =>
    camera.takePhoto().then(photo => share(photo, 'My shot'), e => toast(e.message))),
).style({ bottom: 'safe-bottom', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 16 }))

Router.init(UIScreen(UIButton(UIText('Send a photo')).onClick(async () => {
  try { await Router.push(camera) } catch (e) { toast(e.message) }
})))
```

::: note Note
photos only — there is no video recording; `openFilePicker({ accept: 'video/*' })`
picks a video the user already has.
:::

::: note Note
there is no flash or zoom control — a `CameraView` is the preview, `takePhoto()` and
the facing mode. The phone's flashlight is [Torch](https://le.codes/docs/api/plugins/torch.md), apart from the camera; on Android
an open camera holds it, and `Torch.set()` rejects `"busy"` meanwhile.
:::

## No camera or permission denied: `supported`

Offer the camera only where there is one, and tell the user why it did not open.

```ts
CameraView.supported: boolean                            // static — does this host have the camera view?
camera.on('error', (e: { message: string }) => void)       // the preview could not start or stopped
```

- `supported` is `false` where the host has no camera view: on the desktop, on a web page that
  is not https or localhost, in an app whose `app.json` does not list the plugin, and in headless
  tests (below).
- `Router.push(camera)` and `camera.open()` reject, and nothing is shown, with the reason as the
  message: the permission denied (`The camera permission was denied`), no camera view on this
  host (`CameraView isn't available on this host — …`), another navigation first
  (`… superseded …`).
- After a denial `permissions.query('camera')` is `'denied'`, and `permissions.openSettings()`
  opens the app's page of the system settings, where the user turns the camera back on: iOS
  never asks twice, and the web has no such page ([Permissions](https://le.codes/docs/api/runtime/permissions.md)).
- The `error` event: the preview could not start or stopped — no camera of that facing, the camera
  taken by another app (Android), the browser refused the stream (the web and the web player). A
  `UICameraNode` also sends it when the permission is denied (`onError`), since nothing presents a
  node.
- Headless tests (`lecodes render` / `lecodes test`) have no camera: `supported` is `false`
  unless the run names the view, `--native-view camera`. The preview is then a labelled
  placeholder, `Router.push` works, and `takePhoto()` / `setFacingMode()` reject.

```ts
const camera = CameraView()
camera.widgets(UIWidget(UIButton(UIText('Close')).onClick(() => Router.pop()))
  .style({ top: 'safe-top', left: 16 }))

const openCamera = async () => {
  try {
    await Router.push(camera)                                 // asks for the permission first
  } catch (e) {
    if ((await permissions.query('camera')) === 'denied') {
      toast('Turn the camera on in Settings')
      permissions.openSettings()                              // the app's page of the settings
    } else toast(e.message)
  }
}

Router.init(UIScreen(
  CameraView.supported
    ? UIButton(UIText('Open the camera')).onClick(openCamera)
    : UIText('This device has no camera'),
))
```

## When the camera turns on and off

The camera turns on when its preview is shown (a `UICameraNode`'s once the permission is granted).
On iOS and Android it turns off when the preview leaves the screen — popped, closed, covered by
another screen, or gone with the screen that holds it — and on again when the preview comes back;
a freed `UICameraNode` turns it off for good: there is nothing to release by hand.

::: note Note
on the web the camera, once on, stays on after the preview leaves — the browser's
camera indicator stays lit — until the page is closed (in the web player: until the
`CameraView` is freed; on Web Lite a freed `UICameraNode` turns it off).
:::

- Make one `CameraView()` and push it again each time: on the web every instance keeps its own
  camera stream.
- The device lends its camera to one preview: show one `CameraView` or `UICameraNode` at a time.

## Pitfalls

- A `CameraView` among a screen's children, with buttons positioned absolutely over it, is a web
  habit — and a view is never a child (it is skipped, with an error); the camera full screen is a
  destination with its controls in its widgets, a camera in a screen is a `UICameraNode`:

  ```ts
  UIScreen(camera, shutter.style({ position: 'absolute', bottom: 40 })).open()   // ✗ the view is skipped
  Router.push(camera.widgets(UIWidget(shutter).style({ bottom: 'safe-bottom' })))  // ✓ full screen
  UIScreen(UICameraNode().style({ flexGrow: 1 }), shutter).open()                 // ✓ a part of the screen
  ```

- `camera.close()` on a pushed camera leaves an empty screen; go back with `Router.pop()`:

  ```ts
  camera.close()   // ✗ after Router.push: nothing is on screen
  Router.pop()     // ✓
  ```

## See also

- [Files & share](https://le.codes/docs/api/runtime/files-share.md) — `openFilePicker` for a photo from the library; `share()`
- [Networking](https://le.codes/docs/api/runtime/network.md) — the `File` handle; uploading with `FormData`
- [Stored files](https://le.codes/docs/api/runtime/stored-files.md) — keeping photos on the project's backend
- [UIWidget](https://le.codes/docs/api/ui/widget.md) — the controls over the preview
- [Screens & Router](https://le.codes/docs/api/ui/screen-router.md) — `Router.push` / `pop`, transitions
- [Permissions](https://le.codes/docs/api/runtime/permissions.md) — asking earlier; a denied camera
- [QRScanner](https://le.codes/docs/api/plugins/qrscanner.md) — the camera that reads codes
- [NativeView](https://le.codes/docs/api/ui/native-view.md) — the channel under every view plugin
