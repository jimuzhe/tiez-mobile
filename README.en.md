<div align="center">

# TieZ Mobile

**Copy on your computer, paste on your phone.**<br>
The open-source mobile companion to [TieZ for Windows and macOS](https://github.com/jimuzhe/tiez-clipboard).

**English** · [简体中文](./README.md)

[![Release](https://img.shields.io/github/v/release/jimuzhe/tiez-mobile?style=flat-square&label=Release&color=2f7cf6)](https://github.com/jimuzhe/tiez-mobile/releases/latest) [![Downloads](https://img.shields.io/github/downloads/jimuzhe/tiez-mobile/total?style=flat-square&label=Downloads&color=2f7cf6)](https://github.com/jimuzhe/tiez-mobile/releases) [![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20iOS-2f7cf6?style=flat-square)](https://tiezapp.com/mobile) [![License](https://img.shields.io/badge/License-GPL--3.0-2f7cf6?style=flat-square)](LICENSE)

### [Download](https://tiezapp.com/mobile#mobile-downloads) &nbsp;·&nbsp; [Docs](https://tiezapp.com/docs/en/mobile/) &nbsp;·&nbsp; [Desktop app](https://github.com/jimuzhe/tiez-clipboard)

<br>

<img src="docs/images/readme-hero-en.webp" alt="Clipboard history, the TieZ keyboard, QR code transfer, open source with no sign-up" width="100%" />

</div>

<br>

## Highlights

<table>
<tr>
<td width="50%" valign="top">

**TieZ keyboard**

Switch to it in any text field and tap to insert what you copied on your computer. No app switching, and it never logs your keystrokes.

</td>
<td width="50%" valign="top">

**Scan to transfer**

On the same Wi-Fi, scan the QR code on your computer to send text, photos, videos, and files both ways.

</td>
</tr>
<tr>
<td width="50%" valign="top">

**Sync on your terms**

Sync history over your own WebDAV server and push in real time over MQTT. No account needed, and settings can be imported by QR code.

</td>
<td width="50%" valign="top">

**SMS codes on your computer**

On Android, verification codes are sent to your computer automatically. It is off by default and never sends the full message. On iOS, use the Shortcuts app.

</td>
</tr>
</table>

Also included: an Android Quick Settings tile, app icon shortcuts, and an interface in English, Simplified Chinese, Traditional Chinese, and Japanese.

<br>

<img src="docs/images/readme-transfer-en.webp" alt="Text and files sent between a computer and a phone" width="100%" />

<br>

## Install

| Device | Download |
| :--- | :--- |
| **Most Android phones** | `app-arm64-v8a-release.apk` |
| **Older 32-bit phones** | `app-armeabi-v7a-release.apk` |
| **Emulators** | `app-x86_64-release.apk` |
| **iPhone / iPad** | `TieZ-mobile.ipa`, which you sign yourself; coming to the App Store |

Get them from the [website](https://tiezapp.com/mobile#mobile-downloads) or [Releases](https://github.com/jimuzhe/tiez-mobile/releases/latest) page. To transfer files with desktop 1.0, you need mobile 1.1.0 or later.

<br>

## Connect your computer

1. Install [TieZ](https://tiezapp.com/#downloads) on your computer.
2. **Sync your clipboard**: set up WebDAV on the computer under Settings → Cloud Sync, choose Scan on Mobile, and scan the code with your phone.
3. **Send files**: open LAN File Transfer on the computer and scan the code from the Transfer tab on your phone.
4. **Use the keyboard**: add the TieZ Clipboard keyboard by following the guide in the app.

The [mobile docs](https://tiezapp.com/docs/en/mobile/) cover the keyboard, Shortcuts, and SMS code forwarding in detail.

<br>

## Privacy

Your clipboard content only goes to the WebDAV and MQTT services you set up, or to the computer you paired with on your network.

Except in development builds, the app sends a random ID, the platform, and the version number at most once a day to count active devices and versions. This never includes clipboard content, and the keyboard sends nothing.

<br>

## Development

Built with Expo (React Native).

```bash
npm install
npx expo start
```

The keyboards are native code, so they need a native build. Release commands and signing are described in the [Chinese README](./README.md#参与开发).

<br>

## License

[GPL-3.0](LICENSE) © TieZ
