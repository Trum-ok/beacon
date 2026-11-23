<!-- https://le.codes/docs/guide/install.md -->
# Installation

There is nothing to install to get started: the editor, the AI assistant and the preview all run in the browser at [le.codes/app](https://le.codes/app). The tools below come in when you want to step outside the browser — run projects on your own phone, develop locally, or open compiled apps on a computer. Every build lives on the [Downloads](/releases) page, each with a SHA-256 checksum.

## What le.codes consists of

| Component | What it does | How it installs |
| --- | --- | --- |
| The le.codes platform | Editor, AI assistant, preview and publishing — in the browser | No install required |
| le.codes mobile app | Runs published projects natively on your phone — via a QR code from the editor | App Store, Google Play |
| le.codes Desktop | The desktop runtime: opens compiled projects from a file or by URL, with a development mode | Archive from the Downloads page |
| lecodes-cli | The project compiler and local development tool | npm or a standalone archive |

The components are independent: install only what your scenario needs. For the guide, the browser is enough — plus, from [Your first run](https://le.codes/docs/guide/first-run.md) on, the mobile app.

## System requirements

| Component | Requirements |
| --- | --- |
| The le.codes platform | A current browser: Chrome, Edge, Firefox or Safari |
| Mobile app | An iPhone or iPad on a current iOS; an Android phone or tablet |
| le.codes Desktop | Windows x64; Linux x86-64 — including Astra Linux and Ubuntu (glibc ≥ 2.24, X11, OpenGL ES 3); macOS on Apple Silicon. At least 200 MB of free disk space |
| lecodes-cli | Node ≥ 18 for the npm install; the standalone build needs no Node |

Desktop and the CLI install into the user's home directory and need no administrator rights. An internet connection is only needed to download the archives — once installed, Desktop and the CLI work offline.

## The mobile app

The le.codes phone app is a viewer: scan the QR code of a published project from the editor and the app runs natively, with camera and AR support.

- [App Store](https://apps.apple.com/ru/app/lecodes/id6755405013) — for iPhone and iPad
- [Google Play](https://play.google.com/store/apps/details?id=com.letary.lecodes) — for Android

## le.codes Desktop

Download the archive for your system from the [Downloads](/releases) page.

**Windows.** Unpack the zip archive into any folder and run `lecodes-desktop.exe`.

**Linux** (including Astra). Unpack the tar.gz and, if needed, set the executable bit:

```sh
tar -xzf lecodes-desktop-*-linux-x64.tar.gz
cd lecodes-desktop
chmod +x lecodes-desktop
./lecodes-desktop
```

**macOS.** Open the dmg image and drag le.codes Desktop into Applications.

That's the whole install: the folder contains a ready-to-run executable, no extra files needed.

## The lecodes-cli compiler

The CLI is the npm package `lecodes-cli` (Node ≥ 18); the command it installs is called `lecodes`:

```sh
npm i -g lecodes-cli        # then: lecodes <command>
npx lecodes-cli <command>   # or without installing
```

No Node on the machine? Grab the standalone build from the [Downloads](/releases) page: unpack the archive and run the `install` command — it places the compiler in the user's home directory:

```sh
tar -xzf lecodes-cli-*-linux-x64.tar.gz
cd lecodes-cli
./lecodes install
```

The command copies the compiler to `~/.local/lib/lecodes-cli` and links the executable at `~/.local/bin/lecodes`. If `~/.local/bin` isn't on your `PATH` yet, add it and restart the terminal:

```sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
```

:::note
`./lecodes install --modify-path` adds the directory to `PATH` automatically, and `sudo ./lecodes install --system` installs the compiler system-wide — into a system directory, without touching the user `PATH`.
:::

## Verifying the install

The compiler — print the help and the version:

```sh
lecodes --help      # the command list
lecodes --version   # CLI + optional package versions
```

The runtime — launch le.codes Desktop with no arguments. It opens a start window with system details (version, platform, graphics subsystem, 3D and 2D physics readiness) and demo scenes: the "3D physics playground" for checking 3D physics and the "2D physics playground" for checking 2D physics. If the help prints and the demo scenes open, everything is installed correctly.

The mobile app — open any published project: scan its QR code from the editor.

## Next

- **[Your first run](https://le.codes/docs/guide/first-run.md)** — create a project and open it on your phone.
- **[CLI & local development](https://le.codes/docs/guide/cli.md)** — the project on your machine: hot reload on the device, `push` and `clone`.
- **[API Reference](https://le.codes/docs/api/index.md)** — the full SDK contract.
