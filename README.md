<div align="center">

# TieZ 移动端

**电脑复制，手机粘贴。**<br>
开源的剪贴板同步与互传工具，配合 [TieZ 桌面端](https://github.com/jimuzhe/tiez-clipboard)使用。

**简体中文** · [English](./README.en.md)

[![Release](https://img.shields.io/github/v/release/jimuzhe/tiez-mobile?style=flat-square&label=版本&color=2f7cf6)](https://github.com/jimuzhe/tiez-mobile/releases/latest) [![Downloads](https://img.shields.io/github/downloads/jimuzhe/tiez-mobile/total?style=flat-square&label=下载量&color=2f7cf6)](https://github.com/jimuzhe/tiez-mobile/releases) [![Platform](https://img.shields.io/badge/平台-Android%20%7C%20iOS-2f7cf6?style=flat-square)](https://tiezapp.com/zh/mobile) [![License](https://img.shields.io/badge/许可证-GPL--3.0-2f7cf6?style=flat-square)](LICENSE)

### [下载](https://tiezapp.com/zh/mobile#mobile-downloads) &nbsp;·&nbsp; [使用文档](https://tiezapp.com/docs/mobile/) &nbsp;·&nbsp; [桌面端](https://github.com/jimuzhe/tiez-clipboard)

<br>

<img src="docs/images/readme-hero-zh.webp" alt="剪贴板记录、TieZ 键盘、扫码互传、开源无需注册" width="100%" />

</div>

<br>

## 特点

<table>
<tr>
<td width="50%" valign="top">

**TieZ 键盘**

在任意输入框里切到 TieZ 键盘，点一下就贴出电脑上复制的内容，不用来回切应用。键盘不记录你的按键。

</td>
<td width="50%" valign="top">

**扫码互传**

同一 Wi-Fi 下扫一下电脑上的二维码，文字、照片、视频和文件双向直传。

</td>
</tr>
<tr>
<td width="50%" valign="top">

**同步方式自己选**

用你自己的 WebDAV 同步历史，用 MQTT 实时推送。不用注册账号，扫码就能导入电脑上的配置。

</td>
<td width="50%" valign="top">

**验证码直达电脑**

Android 收到短信验证码后自动发到电脑（默认关闭，不发送短信全文）；iOS 可以用「快捷指令」实现。

</td>
</tr>
</table>

还有：Android 下拉快捷磁贴、长按图标快捷操作，以及简体中文、繁體中文、English、日本語四种界面语言。

<br>

<img src="docs/images/readme-transfer-zh.webp" alt="电脑和手机互传文字与文件" width="100%" />

<br>

## 安装

| 设备 | 下载 |
| :--- | :--- |
| **大多数 Android 手机** | `app-arm64-v8a-release.apk` |
| **较早的 32 位手机** | `app-armeabi-v7a-release.apk` |
| **模拟器** | `app-x86_64-release.apk` |
| **iPhone / iPad** | `TieZ-mobile.ipa`，需自行签名；App Store 即将上架 |

在 [官网](https://tiezapp.com/zh/mobile#mobile-downloads) 或 [Releases](https://github.com/jimuzhe/tiez-mobile/releases/latest) 下载。电脑端是 1.0 时，手机端需要 1.1.0 或更新版本才能扫码互传。

<br>

## 连接电脑

1. 在电脑上安装 [TieZ](https://tiezapp.com/zh/#downloads)。
2. **同步剪贴板**：在电脑的「设置 → 云端同步」填好 WebDAV，点「扫码导入」，用手机扫码。
3. **互传文件**：在电脑上打开「局域网互传」，用手机的「互传」页扫码。
4. **使用键盘**：按 App 里的引导添加「TieZ 剪贴板」键盘。

<details>
<summary><b>键盘的详细说明（iOS）</b></summary>
<br>

首次使用时，在 TieZ「设置」保存 WebDAV 配置并开启「键盘剪贴板历史」。在系统「设置 → 通用 → 键盘 → 键盘 → 添加新键盘」添加「TieZ 剪贴板」。在其他 App 的输入框用地球键切换到 TieZ，再点选一条记录。

在 TieZ 开启「键盘自动拉取」，并在系统键盘设置为 TieZ 开启「允许完全访问」后，切到键盘会从已配置的 WebDAV 读取快照和最新增量。键盘列表支持下拉刷新。关闭完全访问时，数字和符号仍可使用，也可以在 TieZ 的「记录」页手动拉取。WebDAV 连接信息保存在共享钥匙串中，配置 WebDAV 并开启键盘历史后默认同步连接资料，手动关闭自动拉取后不会自动恢复。

键盘显示最近 30 条记录。没有可用记录时，键盘默认显示数字和符号，可点「记录」切换。普通文字、链接和代码点按即插入，单条最多 16,384 个 UTF-16 代码单元。开启「允许完全访问」后，点按图片或富文本会复制到本机系统剪贴板，再在当前输入框点「粘贴」。目标 App 决定接收哪些图片和富文本格式。

需要从 WebDAV 取回的图片和富文本会在点按时下载，此时需要开启「键盘自动拉取」并联网。键盘支持最多 8 MiB 的单张图片和 2 MiB 的单条 HTML。关闭键盘历史或清理本地缓存会清空键盘中的记录。

</details>

<details>
<summary><b>快捷指令「上传到电脑」（iOS）</b></summary>
<br>

在 TieZ「设置 → 云端同步 → MQTT」保存完整配置后，「快捷指令」App 中会出现 TieZ 的「上传到电脑」动作，把一段文字上传到电脑剪贴板。iOS 端支持 mqtt、mqtts、ws、wss 四种协议，使用 TieZ 里保存的配置和端到端加密设置，运行时不打开 TieZ。每次运行的结果会在下次打开 TieZ 时出现在「记录」里，上传失败的记录点按即可重新上传。

验证码同步示例：在「快捷指令 → 自动化」新建「信息」自动化，依次添加「从输入中获取文本」「匹配文本」（如 `\d{4,6}`）和「上传到电脑」。电脑端需要开启「验证码同步」并使用相同的 MQTT 服务器和主题。

</details>

<details>
<summary><b>短信验证码转发（Android）</b></summary>
<br>

在「设置 → 云端同步 → MQTT」保存配置后，打开「自动转发短信验证码」并允许接收短信。收到带验证码的短信时，TieZ 在后台只把验证码发到电脑，不发送短信全文，并使用 TieZ 里的端到端加密设置。没有网络时会在 10 分钟内自动重试。转发结果会出现在「记录」里。电脑端同样需要开启「验证码同步」。

内置规则会找「验证码」「code」等词附近的 4–8 位数字。在「识别规则」里可以添加额外关键词（如「取件码」），或者写一条自定义正则：自定义正则先匹配，有括号时只发送第一个括号里的内容，匹配不到再用内置规则。页面里可以粘贴一条短信，试一试会发送什么。

注意：手机重启后要先解锁一次才会转发。在应用管理里「强行停止」TieZ 后，要重新打开 TieZ 才会恢复转发。部分国产系统还需要在系统设置里允许 TieZ 自启动、后台运行。接收短信和多段短信拼接的实现参考了 [SmsForwarder](https://github.com/pppscn/SmsForwarder)（BSD-2-Clause，见 `modules/tiez-sms/NOTICE.md`）。

</details>

<details>
<summary><b>界面语言</b></summary>
<br>

iOS 和 Android 默认跟随系统语言，可在「设置 → 通用 → 语言」选择简体中文、繁體中文、English 或日本語。重新打开 TieZ 键盘即可读取新的语言偏好。系统权限提示和快捷方式使用系统为应用选择的语言。语言设置不改变剪贴板原文或同步格式。

</details>

<br>

## 隐私

剪贴板内容只会发到你自己配置的 WebDAV、MQTT 服务，或局域网里与你配对的电脑。

除开发构建外，应用每天最多向 `/api/v1/mobile-usage` 发送一次随机编号、平台和版本号，用于统计日活、
版本占比和累计设备数。不含剪贴板内容，键盘不发送。

<br>

## 参与开发

使用 Expo（React Native）开发。

```bash
npm install
npx expo start
```

<details>
<summary><b>构建安装包</b></summary>
<br>

本项目集成了 EAS Build 自动化流水线。

iOS 键盘由 Expo 预构建生成，需要原生构建。签名时将 App Group `group.com.jimuzhe.tiez.keyboard` 分配给主应用 `com.jimuzhe.tiez` 和扩展 `com.jimuzhe.tiez.keyboard`。

- 构建 Android 群测版 APK：

  ```bash
  npm run release:beta:android
  ```

- 构建 iOS TestFlight 版本：

  ```bash
  npm run release:beta:ios
  ```

- 构建 Android / iOS 正式版：

  ```bash
  npm run release:stable:android
  npm run release:stable:ios
  ```

版本统一维护在 `versions.json`。构建脚本会按平台和渠道临时同步
`package.json` 与 `app.json`，EAS 上传完成后自动恢复工作区；`versionCode`
和 `buildNumber` 由 EAS Remote Version 自动递增。

</details>

<details>
<summary><b>更新通道</b></summary>
<br>

Android 和 iOS 测试版通过 `https://api.tiezapp.com/api/v1/latest-version` 检查更新，
该地址超时或出错时改用 `https://tiez.name666.top/api/v1/latest-version`：

- `production` 构建使用 `stable` 通道。
- `beta`、`preview`、`ipa` 和开发构建使用 `beta` 通道。
- Android 返回对应架构或通用 APK 的下载地址。
- iOS 正式版由 App Store 管理更新，不请求自建更新接口。Beta 使用 TestFlight 通道。

安装包仍可托管在 GitHub Release；发布完成后，在 TieZ 管理后台创建对应的
Android 制品并发布。移动制品不填写 Tauri `.sig`。

</details>

<br>

## 许可证

[GPL-3.0](LICENSE) © TieZ
