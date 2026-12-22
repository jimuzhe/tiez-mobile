# TieZ Mobile

TieZ Mobile 是 [TieZ Clipboard Manager](https://github.com/jimuzhe/tiez-clipboard) 的移动端配套应用。本项目旨在增强桌面端的同步体验，通过多种通信协议实现手机与 PC 之间的高效内容流转与文件互传。

## 核心功能

### 界面语言

iOS 和 Android 默认跟随系统语言，可在「设置 → 通用 → 语言」选择简体中文、繁體中文、English 或日本語。重新打开 TieZ 键盘即可读取新的语言偏好。系统权限提示和快捷方式使用系统为应用选择的语言。语言设置不改变剪贴板原文或同步格式。

### 多协议云同步

支持 WebDAV 与 MQTT 协议。通过 WebDAV 实现剪贴板历史记录的持久化存取，利用 MQTT 实现跨设备内容的近实时推送与同步。

### 扫码即连的局域网快传

无需复杂的配对流程，通过扫描二维码即可在移动端与 PC 端之间建立局域网连接。支持文本、图片及视频文件的原画质极速传输，并提供内置的媒体预览与播放功能。

### 深度系统集成 (Android)

- 快捷设置磁贴：支持在 Android 下拉中心添加自定义磁贴，实现一键捕捉并推送当前剪贴板至 PC。
- 应用快捷菜单 (App Shortcuts)：长按应用图标可直接唤起扫码快传、获取远程记录或执行快速同步任务。

### 自动接力逻辑

支持在获取 PC 端远程记录后，自动将最新条目写入移动端系统剪贴板。

### 剪贴板键盘（iOS）

首次使用时，在 TieZ「设置」保存 WebDAV 配置并开启「键盘剪贴板历史」。在系统「设置 → 通用 → 键盘 → 键盘 → 添加新键盘」添加「TieZ 剪贴板」。在其他 App 的输入框用地球键切换到 TieZ，再点选一条记录。

在 TieZ 开启「键盘自动拉取」，并在系统键盘设置为 TieZ 开启「允许完全访问」后，切到键盘会从已配置的 WebDAV 读取快照和最新增量。键盘列表支持下拉刷新。关闭完全访问时，数字和符号仍可使用，也可以在 TieZ 的「记录」页手动拉取。WebDAV 连接信息保存在共享钥匙串中，配置 WebDAV 并开启键盘历史后默认同步连接资料，手动关闭自动拉取后不会自动恢复。

键盘显示最近 30 条记录。没有可用记录时，键盘默认显示数字和符号，可点「记录」切换。普通文字、链接和代码点按即插入，单条最多 16,384 个 UTF-16 代码单元。开启「允许完全访问」后，点按图片或富文本会复制到本机系统剪贴板，再在当前输入框点「粘贴」。目标 App 决定接收哪些图片和富文本格式。

需要从 WebDAV 取回的图片和富文本会在点按时下载，此时需要开启「键盘自动拉取」并联网。键盘支持最多 8 MiB 的单张图片和 2 MiB 的单条 HTML。关闭键盘历史或清理本地缓存会清空键盘中的记录。

### 快捷指令「上传到电脑」（iOS）

在 TieZ「设置 → 云端同步 → MQTT」保存完整配置后，「快捷指令」App 中会出现 TieZ 的「上传到电脑」动作，把一段文字上传到电脑剪贴板。iOS 端支持 mqtt、mqtts、ws、wss 四种协议，使用 TieZ 里保存的配置和端到端加密设置，运行时不打开 TieZ。每次运行的结果会在下次打开 TieZ 时出现在「记录」里，上传失败的记录点按即可重新上传。

验证码同步示例：在「快捷指令 → 自动化」新建「信息」自动化，依次添加「从输入中获取文本」「匹配文本」（如 `\d{4,6}`）和「上传到电脑」。电脑端需要开启「验证码同步」并使用相同的 MQTT 服务器和主题。

### 短信验证码转发（Android）

在「设置 → 云端同步 → MQTT」保存配置后，打开「自动转发短信验证码」并允许接收短信。收到带验证码的短信时，TieZ 在后台只把验证码发到电脑，不发送短信全文，并使用 TieZ 里的端到端加密设置。没有网络时会在 10 分钟内自动重试。转发结果会出现在「记录」里。电脑端同样需要开启「验证码同步」。

内置规则会找「验证码」「code」等词附近的 4–8 位数字。在「识别规则」里可以添加额外关键词（如「取件码」），或者写一条自定义正则：自定义正则先匹配，有括号时只发送第一个括号里的内容，匹配不到再用内置规则。页面里可以粘贴一条短信，试一试会发送什么。

注意：手机重启后要先解锁一次才会转发。在应用管理里「强行停止」TieZ 后，要重新打开 TieZ 才会恢复转发。部分国产系统还需要在系统设置里允许 TieZ 自启动、后台运行。接收短信和多段短信拼接的实现参考了 [SmsForwarder](https://github.com/pppscn/SmsForwarder)（BSD-2-Clause，见 `modules/tiez-sms/NOTICE.md`）。

## 开发与构建

本项目基于 Expo (React Native) 框架开发。

### 环境准备

1. 安装依赖

   ```bash
   npm install
   ```

2. 启动开发服务器

   ```bash
   npx expo start
   ```

### 生产构建

本项目集成了 EAS Build 自动化流水线。iOS 上架流程、真机回归和合规材料见 [App Store 发布核对单](docs/app-store/release.md)。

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

### 更新通道

Android 和 iOS 测试版通过 `https://api.tiezapp.com/api/v1/latest-version` 检查更新，
该地址超时或出错时改用 `https://tiez.name666.top/api/v1/latest-version`：

- `production` 构建使用 `stable` 通道。
- `beta`、`preview`、`ipa` 和开发构建使用 `beta` 通道。
- Android 返回对应架构或通用 APK 的下载地址。
- iOS 正式版由 App Store 管理更新，不请求自建更新接口。Beta 使用 TestFlight 通道。

安装包仍可托管在 GitHub Release；发布完成后，在 TieZ 管理后台创建对应的
Android 制品并发布。移动制品不填写 Tauri `.sig`。

### 匿名使用统计

除开发构建外，应用每天最多向 `/api/v1/mobile-usage` 发送一次随机编号、平台和版本号，用于统计日活、
版本占比和累计设备数。不含剪贴板内容，键盘不发送，可在设置中关闭。

## 开源协议

本项目遵循 [GNU General Public License v3.0 (GPL-3.0)](LICENSE) 开源协议。

---

Designed by TieZ.
