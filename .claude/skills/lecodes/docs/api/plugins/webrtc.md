<!-- https://le.codes/docs/api/plugins/webrtc.md -->
# WebRTC

Real-time audio, video and data between peers: the browser's WebRTC API — `RTCPeerConnection`,
`MediaStream`, `MediaStreamTrack`, `RTCDataChannel`, `mediaDevices.getUserMedia()` — plus
`RTCVideoView`, the tree node that draws a track. Code written against the browser reads the same
here. **Host-optional** — guard with `RTCPeerConnection.isSupported` / `mediaDevices.isSupported`
before offering calls.

A plugin of the app: list it in `app.json` — `"plugins": { "webrtc": "*" }`. On iOS and Android
it runs over libwebrtc (Google's library, in the shell: ~8 MB), on the web over the browser's own
stack. Not on the desktop, headless (`lecodes render`) or Web Lite — `isSupported` is `false` there.

**Signaling is the app's.** The plugin carries no room, no call and no server: the app sends the
descriptions and the candidates to the other side over its own channel (a `WebSocket` to its
backend) and feeds what comes back in. A STUN server gets most peers through; a TURN server
(coturn) is needed for the rest — pass both as `iceServers`.

## At a glance

A 1:1 call, the "perfect negotiation" pattern of the browser, over a signaling channel of the app's:

```ts
const signal = new WebSocket("wss://signal.example.com/ws")
const send = (msg: object) => signal.send(JSON.stringify(msg))

const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] })
const local = await mediaDevices.getUserMedia({ audio: true, video: { facingMode: "user" } })
for (const track of local.getTracks()) await pc.addTrack(track, local)

const mine = RTCVideoView({ track: local.getVideoTracks()[0], mirror: true }).style({ width: 120, height: 160 })
const theirs = RTCVideoView().style({ flex: 1 })
pc.ontrack = (e) => { if (e.track.kind === "video") theirs.track = e.track }

pc.onnegotiationneeded = async () => {
  await pc.setLocalDescription()                                   // an offer
  send({ type: "description", description: pc.localDescription })
}
pc.onicecandidate = (e) => send({ type: "candidate", candidate: e.candidate })

// one message after the other: a candidate must not be added while a description is still being set
let chain = Promise.resolve()
signal.addEventListener("message", (text) => { chain = chain.then(() => handle(JSON.parse(text))) })
const handle = async (msg) => {
  if (msg.type === "description") {
    await pc.setRemoteDescription(msg.description)
    if (msg.description.type === "offer") {
      await pc.setLocalDescription()                               // the answer
      send({ type: "description", description: pc.localDescription })
    }
  } else if (msg.type === "candidate") {
    await pc.addIceCandidate(msg.candidate)
  }
}

UIScreen(theirs, mine).open()
// … later
pc.close()
for (const track of local.getTracks()) track.stop()
```

## API

What the browser has, with the differences a host-side object brings (below).

```ts
// the devices — navigator.mediaDevices of the browser
mediaDevices.isSupported: boolean
mediaDevices.getUserMedia(constraints?: MediaStreamConstraints): Promise<MediaStream>
  // { audio?: boolean | AudioConstraints, video?: boolean | VideoConstraints }
  // VideoConstraints: { deviceId?, facingMode?: "user" | "environment", width?, height?, frameRate? }
  // rejects "denied" / "notFound" / "failed"
mediaDevices.enumerateDevices(): Promise<DeviceInfo[]>      // { deviceId, kind, label, facing? }
mediaDevices.setAudioOutput("earpiece" | "speaker"): Promise<void>   // the phone's route; a no-op on the web
mediaDevices.ondevicechange / addEventListener("devicechange", …)

// a track
track.id, track.kind, track.label, track.readyState ("live" | "ended"), track.muted
track.enabled = false                        // silence / black frames; stays in every connection
track.stop()                                 // releases the device
track.applyConstraints({ facingMode: "environment" })   // the other camera; the track and its senders stay
track.getSettings(): Promise<TrackSettings>  // a promise: the host knows
track.onended / onmute / onunmute

// a stream: a group of tracks
new MediaStream(tracks?)
stream.id, stream.active, getTracks(), getAudioTracks(), getVideoTracks(), getTrackById(), addTrack(), removeTrack()

// the connection
RTCPeerConnection.isSupported: boolean
new RTCPeerConnection(configuration?)        // { iceServers, iceTransportPolicy, bundlePolicy, iceCandidatePoolSize }
pc.createOffer(options?) / createAnswer(): Promise<RTCSessionDescription>
pc.setLocalDescription(description?)         // none = the implicit form: an answer to a pending offer, an offer otherwise
pc.setRemoteDescription(description)
pc.addIceCandidate(candidate | null)          // null / empty = the end of the remote candidates
pc.localDescription, remoteDescription, signalingState, iceGatheringState, iceConnectionState, connectionState
pc.restartIce(), getConfiguration(), setConfiguration(c)
pc.addTrack(track, ...streams): Promise<RTCRtpSender>            // a promise: the host makes the sender
pc.removeTrack(sender): Promise<void>
pc.addTransceiver(trackOrKind, { direction?, streams?, sendEncodings? }): Promise<RTCRtpTransceiver>
pc.getTransceivers() / getSenders() / getReceivers()             // the SDK's copy, synced after every description and on every track
pc.getStats(track?): Promise<Map<string, any>>                   // the RTCStatsReport: id → { type, timestamp, … }
pc.createDataChannel(label, init?): RTCDataChannel
pc.close()
pc.onnegotiationneeded / onicecandidate / ontrack / ondatachannel / on…statechange

sender.track, sender.replaceTrack(track | null), sender.getParameters() (a promise), sender.setParameters({ encodings })
transceiver.mid, direction (settable), currentDirection, sender, receiver, stop()

// a data channel
channel.label, ordered, protocol, negotiated, id, readyState, binaryType ("arraybuffer")
channel.send(string | ArrayBuffer | ArrayBufferView)   // before the host made it: queued
channel.getBufferedAmount(): Promise<number>           // a promise — there is no bufferedAmount property
channel.bufferedAmountLowThreshold
channel.close()
channel.onopen / onmessage (e.data: string | ArrayBuffer) / onclose / onerror / onbufferedamountlow

// the picture
RTCVideoView.isSupported: boolean
RTCVideoView({ track?, objectFit?: "cover" | "contain", mirror? }): RTCVideoView   // a NativeView: embed it or open() it
view.track = track | null                     // changes at any time
view.objectFit, view.mirror
view.on("resize", ({ width, height }) => …)   // the first frame, and every change of the picture's size
```

## What differs from the browser

The objects live in the host and a call crosses to it, so what the browser answers from its own
memory is a promise here when the host must be asked: `addTrack`, `addTransceiver`,
`track.getSettings()`, `sender.getParameters()`, `channel.getBufferedAmount()`. `getTransceivers()`
answers at once from the SDK's copy, refreshed after every description set and on every `track`
event — the moments the mids and the directions change. A data channel is returned at once, in
the "connecting" state; what is sent before the host made it is queued. Events come as plain
objects with `type` and `target`, on `on<type>` handlers and `addEventListener` alike.

A `MediaStream` is a grouping and its id a label on the wire: on the web the browser gives the
stream it sends its own id, so compare tracks, not stream ids, across peers.

## Groups, an SFU

The wire is the peer connection, not a call: a mesh of 1:1 connections serves a small group (up to
four or so); past that an SFU is the answer, and a client of one (mediasoup-client, LiveKit's) runs
in the app's bundle over these objects — `addTransceiver` with `sendEncodings` is the simulcast an
SFU asks for, `getStats` what it measures with.

## See also

- [Service](https://le.codes/docs/api/plugins/service.md) — the raw channel the typed wrappers stand on.
- [NativeView](https://le.codes/docs/api/ui/native-view.md) — what `RTCVideoView` is as a tree node.
