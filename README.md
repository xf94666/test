# QuizBook · 资料与记录

一个只做安卓端的极简本机资料工具：**资料**、**做题记录** 两个页面。试卷和图片放在自己的电脑上，手机通过局域网访问；记录先存在手机本地。

工作名 `QuizBook`，包名 `com.quizbook.local`，当前版本 `0.2.0`。

## 两个页面

### 资料

- **新建试卷**：填名称、可选分类，再放内容。
- 内容支持两种方式：
  - 上传文件：PDF、Word（`.docx`）、图片、`.txt` / `.md`；
  - 直接粘贴文本，保存成一份文本试卷。
- 资料列表显示名称、分类、日期、大小；支持搜索、分类筛选、刷新。
- 图片上传时自动压缩，原图不会被改动；单文件上限 25MB。
- 文本试卷点开直接在应用内阅读；PDF / 图片 / Word 仍用原有查看器。
- 删除先进入垃圾站，可还原或彻底删除。

### 做题记录

- 新建一条记录时，可以选择关联某份试卷，也可以不关联。
- 记录内容为纯文本，适合写“错了哪几题、为什么错、下次注意什么”。
- 支持按试卷筛选、编辑、删除。
- 记录保存在手机 `localStorage`，不上传服务器；换手机或清数据会丢。

### 关于

- 显示当前版本。
- **检查更新**：从 GitHub Releases 读取最新版本。
- 安卓包启动时会自动检查；发现新版本后自动下载 APK，并拉起系统安装器。
- **GitHub 下载**：直接用系统浏览器打开 `https://github.com/xf94666/test/releases/latest`。

## 目录

```
server/            Node 单进程：静态页 + /api/v1 + 文件存储
server/lib/files.js 资料上传、编号、分类、垃圾站
data/library/      资料原件与 meta.json
web/               无框架前端：index.html / css / js
android/           WebView 壳：MainActivity、Manifest、build.ps1、version.txt、dist/quizbook.apk
docs/              设计文档
```

## 跑起来

```powershell
cd D:\Code\Project\vibe\test
node server\server.js
# 浏览器打开 http://127.0.0.1:8730
```

数据写在 `data\`，可用环境变量 `QUIZBOOK_DATA` 改到别处；端口默认 `8730`。

第一次打开会要求创建账号，第一个账号无需邀请。之后加入同一个圈子需要邀请码：服务端启动日志会打印，或看 `data\invite.txt`；也可用 `QUIZBOOK_INVITE` 固定。

## 安卓打包

默认服务器地址写在 `android\server.txt`，打包时作为 `assets/server.txt` 放进 APK。当前是 `http://192.168.31.239:8730`；电脑 IP 变了就改这个文件再打包，或在登录页修改服务器地址。

```powershell
$env:JAVA_HOME='D:\Download\jdk\jdk17'
$env:ANDROID_HOME='D:\Code\Develop\AndroidSdk'
android\build.ps1
# 或构建后直接安装
android\build.ps1 -Install -Serial 6b12428
```

产物：`android\dist\quizbook.apk`。

## 更新

App 读 `https://api.github.com/repos/xf94666/test/releases/latest`，取 tag 作为版本号，下载 release 里的 `.apk`。发版时：

1. 修改 `android\version.txt`（例如 `0.2.1`）；
2. 构建 APK；
3. 在 GitHub 建一个 release，tag 用 `v0.2.1`，上传 APK 作为 asset。

没有 release 或没有 `.apk` asset 时，检查更新只会提示“还没有发布版本”。

## 分支

当前只使用 `main` 单分支开发：本地修改、测试通过后直接提交到 `main`，不再维护 `develop` / `feature/*` / `release/*`。需要留档时用 tag，例如 `v0.2.0`。

## 已知限制

- 资料存在电脑的 `data/library/`，手机需要和电脑在同一局域网，或能访问 `server.txt` 里的地址。
- 记录只在本机，不跨设备同步。
- 上传压缩只处理图片；PDF / Word 不重新编码。
- `.doc` 旧格式不支持，请先另存为 `.docx` 或 PDF。
- 自动更新依赖 GitHub Releases；国内网络打不开 GitHub 时需要自备网络条件。
