# QuizBook · 资料与记录

一个只做安卓端的极简本机资料工具：**资料**、**做题记录**、**我的** 三个页面。所有内容都保存在手机本机，不需要电脑、服务器、账号或登录。

工作名 `QuizBook`，包名 `com.quizbook.local`，当前版本 `0.2.6`。

## 页面

### 资料

- **新建试卷**：填名称、可选分类，再放内容。
- 内容支持两种方式：
  - 上传文件：PDF、Word（`.docx`）、图片、`.txt` / `.md`；
  - 直接粘贴文本，保存成一份文本试卷。
- 资料列表显示名称、分类、日期、大小；支持搜索、分类筛选。
- **编辑**：试卷详情里可以改名称、分类、备注；文本试卷还能直接改正文，保存后版本号加 1。
- **分享导入**：在文件管理器、微信、QQ、飞书等 App 里把文件或文本分享到「资料与记录」，确认后复制到本机资料库；原文件不受影响。
- **分类管理**：资料页顶部可进入分类管理，分类栏末尾的“＋ 分类”可直接新建；分类可手动创建、改名、批量合并或删除，改名/删除会同步到资料和记录。

### 做题记录

- 新建记录时可以关联试卷，也可以只填分类和内容。
- 关联试卷的输入框支持按名称搜索，输入关键字后点选即可；也可以直接输入。
- 记录本身带分类，可按分类筛选，也可按内容、试卷名、分类搜索。
- 记录内容为纯文本，支持编辑、删除。

### 我的

- **外观**：默认浅色，可切换深色；选择会保存在本机。
- **更新**：显示当前版本，手动检查更新；发现新版本后自动下载并拉起安装器。
- **安装更新权限**：Android 8 及以上需要在系统设置里允许「资料与记录」安装未知应用；没开时这里会提示并可直接跳转。
- **数据**：查看资料/记录数量；备份与恢复为预留功能。
- **分类管理**：同一套分类的入口，可新建、改名、批量合并或删除。

### 关于

- 显示当前版本。
- **检查更新**：从 GitHub Releases 读取最新版本；安卓包启动时也会自动检查。
- **GitHub 下载**：直接用系统浏览器打开 `https://github.com/xf94666/test/releases/latest`。

## 数据存在哪里

- 试卷元数据、做题记录：WebView 的 `localStorage`（键 `qb.local.v1`）。
- 上传的原始文件：WebView 的 IndexedDB（数据库 `quizbook-local`，仓库 `files`）。
- 卸载 App 或在系统设置里清除应用数据，会把资料和记录一起删掉。重要资料请另存一份原文件。

## 目录

```
web/               无框架前端：index.html / css / js
android/           WebView 壳：MainActivity、Manifest、build.ps1、version.txt、dist/quizbook.apk
docs/              设计文档
server/            早期服务器版代码，仅作历史留档；当前 App 不依赖它
data/              早期服务器版的数据样例，仅作历史留档
```

## 安卓打包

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

1. 修改 `android\version.txt`（例如 `0.2.6`）；
2. 构建 APK；
3. 在 GitHub 建一个 release，tag 用 `v0.2.6`，上传 APK 作为 asset。

没有 release 或没有 `.apk` asset 时，检查更新只会提示“还没有发布版本”。

Android 8 及以上，第一次更新前需要在「我的 → 安装更新权限」里允许安装未知应用，否则系统会拦下安装器。小米/红米在安装时还可能依次提示「未查询到 ICP 备案」和「未经安全检测」，按提示点继续并勾选“已了解”即可，这是系统侧载确认，App 不能跳过。

## 分支

只使用 `main` 单分支开发：本地修改、测试通过后直接提交到 `main`，不维护 `develop` / `feature/*` / `release/*`。需要留档时用 tag。

## 已知限制

- 资料和记录只在本机，不跨设备同步。
- 上传压缩只处理图片；PDF / Word 不重新编码。
- `.doc` 旧格式不支持，请先另存为 `.docx` 或 PDF。
- 自动更新依赖 GitHub Releases；国内网络打不开 GitHub 时需要自备网络条件。
