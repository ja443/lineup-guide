# Lineup Guide for Roku

A Roku app for the guide, On Demand, details and search, sideloaded in developer mode. Roku has no web view,
so the screens are written for Roku (SceneGraph + BrightScript) and use the Lineup server's API. A change to the
web guide has to be made here too.

Live TV needs a Lineup server with `/api/hls` (added together with this app). An older server still gives the guide
and On Demand.

## Install

1. On the Roku remote press Home three times, Up twice, then Right, Left, Right, Left, Right. Enable the installer, accept
   the agreement and choose a password. The Roku restarts. Note the address it shows.
2. In a browser on the same network open `http://<roku-ip>`, sign in as `rokudev` with that password, choose Upload,
   pick the zip and install it.
3. In the app press OK and enter the Lineup server's address, such as `192.168.1.20`. The port is 8788 unless you add another.

A Roku holds one sideloaded app at a time.

## Remote

| Button | What it does |
| --- | --- |
| D-pad, OK, Back | Move, choose, go back. Back on the guide leaves the app |
| Rewind / Fast forward | Page up / down |
| Play/Pause | Watch the selected show; pause while watching |
| OK, on a live channel | Open the info banner: Info, CC, Last 4, Favorites, Audio |
| * | Change the server address, from the guide |

## Build

```sh
cd roku
zip -r -9 lineup-guide-roku.zip manifest source components images fonts
```

Raise `build_version` in `manifest` for each release: Roku refuses to install an identical package again.
`npx -p brighterscript bsc --rootDir . --createPackage false --copyToStaging false` checks the code.

## How it fits together

- `MainScene` keeps the stack of screens, gets every key press and passes it to the open screen, and repeats held keys.
- Screens in `components/screens` keep their own focus. They ask `MainScene` for anything outside themselves through their `action` field.
- `Player` is the only video node. The corner and full screen are the same stream at two sizes.
- `InfoBanner` is the bar over a live channel. It asks `/api/now` what is on, and tells `Player` what was chosen through its
  `action` field. The last channels and the favorites are kept on the Roku. `firetv/` has the same banner in `InfoBanner.kt`.
- `ApiTask` makes the requests off the render thread and turns the server's times into seconds.

The font is [Inter](https://rsms.me/inter/), under the SIL Open Font License (`fonts/OFL.txt`).
