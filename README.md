# QuizBook · 安卓刷题 + 自己的题库服务器

自用资料与刷题系统：**只做安卓端**。资料、收藏/错题、我的三个标签；题库和资料放在自己的一台服务器上，不依赖域名和 HTTPS。

工作名 `QuizBook`，包名 `com.quizbook.local`，当前版本 `0.0.5`。

## 现在已经能做什么

- 三个标签：**资料**（默认）、**错题**、**我的**。刷题不再单独占一个 Tab，只在错题里「重练」或浏览题目时用到。
- 错题与收藏：做错的题自动进错题；浏览整卷时点星标、加知识点标签，也会进这个列表顶部，可按题库分别查看「收藏的」。
- 题库：服务端保存题库，客户端首次同步后缓存在本机；断网也能做题（答题记录联网后补传）。
- 刷题：单选点一下即判分；多选选完提交；判断题点“正确/错误”；填空题输入后提交；大题答案默认隐藏，点“查看参考答案”才展开，再按 0.5 分步自评。
- 浏览整卷：点题库上的「浏览整卷」连续看完整张卷子；可给每道题打星标、加知识点标签、按需展开参考答案；顶部可切换「只看标记」。
- 资料库：Word / PDF / 图片统一当一个「文件」管，服务器自动发 `F0001` 这样的编号；可按分类、文件名、编号、知识点搜索；支持多选批量上传、查看、改分类/备注、替换文件、刷新列表。
- 删除与垃圾站：所有「删除」都是先移入垃圾站，列表里立刻隐藏、原件保留；垃圾站可查看、还原或彻底删除。还原后自动回到资料库。
- 内置查看与标注：PDF、图片直接在 App 里打开，可以用画笔、高亮、文字、橡皮、撤销、清空本页；标注先存在本机，点「上传批注」生成一份 `-批注` 副本，原件不动，服务器版本 +1。
- Word 查看：`.docx` 在 App 内只读排版（保留标题、表格、图片），可写「旁注」并上传为备注；正文修改仍需外部应用改完再「替换文件」。
- 打开文件：还保留「外部打开」入口，先下载到本机 `Android/data/com.quizbook.local/files/docs`，再交给 WPS / 系统阅读器。
- 分类：每道题带 `topic`（卷/章节/题型）和 `tags`，错题按题库归集；连续答对 2 次自动移出错题本。
- 导入：`.docx` 试卷上传到服务器解析，先在手机上预览题量、题型、警告，再确认入库。
- 更新：App 内「我的 → 检查更新」查 GitHub Releases 最新 tag，发现新版本就在 App 内下载 APK 并拉起系统安装器；启动时也会静默检查一次。
- 统计：今日题数/正确率、题库进度、累计正确率、练习天数；答题记录按月写入服务器。

当前未做：Excel/PDF/Markdown 导入、拍照识题、题库在线编辑、多用户登录（数据结构已按 `userId` 预留，固定 `u1`）。

## 跑起来

```powershell
cd D:\Code\Project\vibe\test
node server\server.js
# 浏览器打开 http://127.0.0.1:8730
```

数据写在 `data\`，可用环境变量 `QUIZBOOK_DATA` 改到别处。端口默认 `8730`。

## 平板 / 手机测试

USB 连上后，把手机的 8730 反向映射到电脑，App 默认服务器地址就是 `http://127.0.0.1:8730`：

```powershell
adb reverse tcp:8730 tcp:8730
adb install -r android\dist\quizbook.apk
adb shell am start -n com.quizbook.local/.MainActivity
```

重新打包：

```powershell
android\build.ps1 -Install -Serial 6b12428
```

换服务器地址：App 里「我的 → 改服务器地址」，填 `http://电脑局域网IP:8730`。

## 导入一份试卷

App 内：「我的 → 选择 Word 文件 → 确认入库」。解析规则按试卷常见结构：

- 卷：`第X卷` / `A 卷`；大题：`一、单项选择题`、`二、填空题`、`三、判断题`、`四、简答题`…
- 答案区：`A 卷参考答案与评分要点`，按大题序号归并；选择题读答案行后的连续字母，判断题读“正确/错误/√/×”，填空与大题读 `【1】`、`【第 1 题】`、`【（1）】` 块。

先干跑看解析结果：

```powershell
node tools\import.js "D:\School\3-1\复习资料\数据库系统概论期末模拟试卷（A、B、C 卷）与参考答案.docx"
```

实测该文件：110 题（单选 30 / 填空 26 / 判断 15 / 大题 39），25 个知识点，1 条重复警告。

## 资料库：Word / PDF / 照片

App 底部「资料」就是最简单的文件查看系统：

- 上传：右上角「＋」选 Word、PDF 或相册照片；可一次多选，多个文件只填一次分类，服务器逐个保存并分配编号 `F0001`、`F0002`…，完成后列表自动刷新。
- 搜索：按文件名、编号、分类、知识点即时过滤；分类可以用预置的，也可以自己输入。
- 刷新：资料页右上角「刷新」重新拉取服务器列表，适合在电脑上改过文件后同步。
- 内置查看：PDF / 图片点「查看 / 批注」直接在 App 内打开，不需要装 WPS；PDF 支持翻页，图片按原尺寸显示。
- 标注：画笔、高亮、文字、橡皮、撤销、清空本页。标注按页保存在本机 `localStorage`，关掉再打开还在。
- 上传批注：点「上传批注」会逐页生成一份带笔迹的 PDF（图片则生成 JPG），上传为同一编号下的「批注版」，列表显示「有批注版」；原件和原文件内容完全不动。
- 查看批注版：详情页点「查看批注版」，在 App 内只读打开；确认错了可以继续在原文件上改、再覆盖上传批注。
- Word：点「查看 / 批注」用 Mammoth 转成只读排版，可写旁注；旁注上传后写进文件备注。正文编辑请「外部打开」后用 WPS 改，再回来「替换文件」。
- 本地修改：详情里的文件名、分类、备注改了只存在本机（列表显示「未上传修改」），点「上传修改」才写回服务器。
- 替换内容：在别的应用里改完 Word/PDF，回到 App 点「替换文件」重新上传，服务器保留同一个编号和分类，版本 `v2`。
- 移入垃圾站：详情页点「移入垃圾站」，文件从资料列表消失但原件保留；点资料页「垃圾站 N」进入，可还原或彻底删除。
- 权限：每个文件有 `ownerId` 和 `visibility`（默认 `public`），列表只返回公开文件或自己的文件；还没有登录系统。

**为什么不做内置 Word/PDF 正文编辑**：浏览器内核里改 docx 会丢排版，改 PDF 正文等于重排整页。现在把「查看 + 标注」放进 App，把「改正文」留在 WPS；标注生成的是扁平化副本，原件始终保留，所以改错了可以重来。

原件位置：`data/library/<file_id>/original.<ext>`，元信息同目录 `meta.json`。

## 目录

```
server/            Node 单进程：静态页 + /api/v1 + docx 切题 + 文件存储
server/lib/files.js 资料库：上传、编号、搜索、分类、替换
data/library/      资料原件与 meta.json
web/               无框架前端：index.html / css / js（net.js 走 Native.api 或同源 fetch）
android/           WebView 壳：MainActivity、Manifest、build.ps1、version.txt、dist/quizbook.apk
tools/import.js    CLI 试解析 docx
docs/              设计文档与分支规范
```

## API（`/api/v1`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/meta` | 名称、apiVersion、版本、userId |
| GET | `/banks` | 题库列表（不含题目） |
| GET | `/banks/:id` | 单个题库（含题目） |
| POST | `/import/docx` | `{name, data(base64)}` → 解析预览，不入库 |
| POST | `/banks` | `{bank}` → 入库/覆盖，版本 +1 |
| POST | `/attempts` | `{attempts}` → 追加答题记录 |
| GET | `/stats?userId=` | 汇总统计 |
| GET | `/files?q=&category=&trash=1` | 资料库列表；默认不含垃圾站，`trash=1` 只看垃圾站，返回 `trashCount` |
| POST | `/files` | `{name,data(base64),category,tags,note,id?}` → 上传或替换，自动编号 |
| GET | `/files/:id` | 单个文件元信息 |
| PATCH | `/files/:id` | 改 `name/category/tags/note/visibility` |
| DELETE | `/files/:id` | 移入垃圾站（软删除，原件保留） |
| POST | `/files/:id/restore` | 从垃圾站还原 |
| DELETE | `/files/:id/purge` | 彻底删除垃圾站文件及原件 |
| GET | `/files/:id/raw` | 下载/预览原件 |
| POST | `/files/:id/marks` | `{data(base64),name,ext,note}` → 保存批注副本，原件不动，版本 +1 |
| GET | `/files/:id/marked` | 下载批注副本 |

题库 schema `qbank/1`；题型 `single|multiple|judge|fill|essay`；大题保留 `answer[0]` 作为参考答案，由 UI 控制隐藏。

## 分支与版本

`main` 只接 release/hotfix 并打 tag；`develop` 集成；功能在 `feature/<模块>-<短描述>`；发布用 `release/x.y.z`。版本号三位（`0.0.1`），默认末位 +1，`versionCode = 主*10000 + 次*100 + 修`。详见 [开发与分支规范](docs/开发与分支规范.md)。

发布走 GitHub，不在本地直接 merge：

1. `feature/*` 推送到 GitHub，开 PR 合进 `develop`。
2. 从 `develop` 切 `release/0.0.x`，改 `android/version.txt` 并构建 `android\dist\quizbook.apk`。
3. 推 `release/0.0.x`，开 PR 合进 `main`；合并后在 `main` 的合并提交上打 `v0.0.x` tag。
4. 用这个 tag 建 GitHub Release，上传 `quizbook-0.0.x.apk` 作为 asset。App 的「检查更新」读的就是 `releases/latest`。
5. 再开一个 `main → develop` 的 PR，把发布提交回合到开发分支。

```powershell
git push -u origin main develop
git push -u origin feature/xxx
# 在 GitHub 上开 PR 并合并；合并后：
git fetch origin
git tag v0.0.2 origin/main
git push origin v0.0.2
```

## 已知限制

- 只解析 `.docx`，旧版 `.doc`、扫描版 PDF 不行。
- 批注版 PDF 是逐页图片拼成的，能看能打印，但没有文字层、不能搜索、体积会变大（42 页试卷约 5 MB，上传需几十秒）。
- 图片标注按原图分辨率生成 JPG；超大照片或几十页 PDF 的导出会占用较多内存，暂未做页数限制。
- 批注版只读，不能在批注版上继续加新标注；要继续改就在原文件上重新标、再上传覆盖。
- 切题依赖标题和答案区格式；格式差异大的资料会进警告列表，需要人工改文档或后续加编辑器。
- 单用户固定 `u1`，没有登录和鉴权；不要把端口直接暴露到公网，远程用 Tailscale/WireGuard。
- 平板是 HyperOS/MIUI 时，`adb install` 可能被“USB 安装/身份验证”拦住，需要在平板上手动确认一次。
