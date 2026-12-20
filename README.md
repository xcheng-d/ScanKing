<div align="center">

<img src="docs/hero.svg" alt="扫描王 ScanKing — 免费、无广告、完全离线的文档扫描 App" width="860" />

<p>
  <img src="https://img.shields.io/badge/Version-0.1.6-2f6bff" alt="Version 0.1.6" />
  <img src="https://img.shields.io/badge/License-MIT-2f6bff" alt="MIT" />
  <img src="https://img.shields.io/badge/Platform-Android%20%7C%20Windows-2f6bff" alt="Platform" />
  <img src="https://img.shields.io/badge/Rust-2021-orange" alt="Rust" />
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/OCR-%E7%A6%BB%E7%BA%BF%E4%B8%AD%E8%8B%B1%E6%96%87-16a34a" alt="Offline OCR" />
</p>

**被扫描 App 的收费和广告气到，于是用 Rust 写了一个自己的。**
数据永远只在你的设备上 —— 无广告、无会员、运行期无网络请求。

</div>

## 界面预览

<p align="center">
  <img src="docs/screens.svg" alt="文档库 / 智能裁剪 / 页面操作" width="920" />
</p>

## 项目简介

ScanKing（扫描王）是一个**完全离线**的文档扫描工具：用手机或电脑摄像头拍摄纸质材料，自动检测边界、透视矫正、增强为可打印的扫描件，再导出 PDF、保存图片或进行离线 OCR 识别。

它适合处理合同、发票、证件、书页、白板等场景。图像算法与 OCR 推理均为纯 Rust 实现（无 OpenCV、无原生动态库），应用运行时不发起任何 HTTP 请求，文档只保存在本机应用私有目录。

- **已验证平台**：Windows 桌面、Android（真机/模拟器）。
- **iOS**：仓库中仅有图标资源，暂无构建文档与脚本。
- **当前版本**：`0.1.6`（见 `src-tauri/tauri.conf.json`）。

## 核心特性

### 拍摄与导入

- 新建扫描或为已有文档添加页；设备支持时优先使用原生静态拍照（`ImageCapture.takePhoto()`），失败自动回退视频帧截图。
- 桌面上使用原生多选文件对话框，Android 使用系统相册选择器。
- **快速响应**：原图字节先写入磁盘并立即返回，方向校正、缩放、边缘检测、失焦检测、预览图与缩略图在后台并行生成，处理期间可继续拍摄下一张。
- 边缘检测置信度低于 `0.45` 时提示手动检查裁剪框；Laplacian 清晰度低于阈值时提示可能拍糊、建议重拍。两者只提示，不阻断保存。
- 新建扫描后未添加页面就退出会自动清理空文档；从相机缩略图返回会回到相机并重新初始化。

### 智能检测与裁剪

- 多组自适应 Canny / 梯度阈值与色差边缘提取；候选四边形按矩形度、边缘支持率、面积占比综合评分。
- 全分辨率梯度采样 + 抛物线插值 + 最小二乘直线拟合，实现**角点亚像素精化**；单应矩阵透视矫正采用 Catmull-Rom 双三次采样。
- 编辑器支持：拖动四角微调（2.4× 放大镜）、拖动边中点平移整条边、拖动四边形内部整体移动；可一键“自动检测”或设为“整页”。
- 裁剪阶段可旋转预览，点击“下一步”才持久化几何与重处理；编辑区支持 `1×–4×` 缩放、按钮/滚轮/双击缩放与拖动平移。

### 六种滤镜与画质增强

| 滤镜 | 标识 | 说明 |
|---|---|---|
| 原图 | `original` | 不做滤镜处理 |
| 增强 | `enhance` | 提亮、去底色，带自适应 USM 锐化 |
| 黑白 | `bw` | 白底黑字，可调风格参数 |
| 黑字红章 | `bw_red` | **新页默认**，正文转黑、红章/红字保留红色 |
| 灰度 | `gray` | 灰度扫描件 |
| 去阴影 | `shadow` | 灰度 + 阴影抑制 |

- **黑白参数**：柔和 / 经典 / 高对比三种预设，以及对比度、亮度、颗粒感三个滑块（范围均为 `-50 ~ 50`）；预览 180ms 防抖，确认后写入页面元数据。
- **黑字红章**：基于相对纸面红度、红区抑制与连通域去噪，红色印章压在黑字上也能保留，避免黑边/红边。
- **二值化与锐化**：使用 33×33 局部窗口的 Sauvola 软边界二值化与软门控 USM，平坦区域不过度锐化。
- 滤镜阶段**按住图片可查看未滤镜原图**，方便对比效果。

### 多页与批量操作

- 文档详情页缩略图**长按约 420ms 后拖动排序**，拖到屏幕边缘自动滚动，松手保存顺序。
- 文档菜单进入**批量旋转 / 批量移动 / 批量修改滤镜**模式后，可在页面网格上**滑动连续选择**，边缘自动滚动；底部显示已选页数。
- 批量修改滤镜可一次将多种滤镜之一应用到所有选中页；批量移动可把选中页迁入其他文档（失败自动回滚）。
- 编辑器内可直接切换到上一页 / 下一页，切换前自动保存当前页几何。
- 添加页时点击缩略图会打开页面预览，在预览中再点“编辑”进入编辑器。
- **证件拼页**：选择两页合成一张 2480×3508 的 A4 白底页面，上下居中、中间虚线，追加到文档末尾。

### 页面预览与导航

- 上一页 / 下一页切换；单指拖动平移（放大后生效）、双指缩放与扭转旋转、滚轮缩放、双击在 `1×/2×` 间切换。
- 单指横向滑动 ≥ 56px 快速换页。
- 层级返回：文档库 → 文档详情 → 页面预览 → 裁剪/滤镜编辑器；按进入顺序逐级返回，从文档库根界面返回才退出应用。

### OCR、搜索与导出

- 离线 OCR：PaddleOCR v4 ONNX 模型 + `tract-onnx` 纯 Rust 推理，支持中英文；首次识别自动从内置资源安装模型，结果按页缓存为 `ocr.txt`，重复识别直接复用。
- 全文搜索：按文档标题、标签或 OCR 识别文本搜索。
- PDF 导出：可选“自适应页面”或“A4 居中”，图像质量滑块 `50–95`（默认 `85`），输出到应用数据目录的 `library/exports/`。
- Android 支持系统分享面板（微信/QQ 等）并将页面图片保存到 `Pictures/ScanKing`；Windows 将图片保存到 `%USERPROFILE%\Pictures\ScanKing`，并提供“打开 PDF/图片”入口。**桌面端暂不支持系统分享。**

## 工作原理

<p align="center">
  <img src="docs/flow.svg" alt="拍摄 → 自动检测边缘 → 透视矫正 → OCR / 导出 PDF" width="860" />
</p>

拍摄后前端仅做快速写入，后端并行完成：EXIF 方向校正与缩放 → 灰度/模糊/色差边缘提取 → 多候选四边形评分 → 全分辨率亚像素角点精化 → 单应矩阵透视矫正 → 滤镜 / 二值化 / 锐化 → 预览图与缩略图生成。低置信度和疑似失焦只给出提示，不阻断流程。OCR 由 `tract-onnx` 运行 PaddleOCR v4 模型（检测 `960×960`，识别高度 `48`，方向分类宽度 `192`），全程离线。

## 技术栈与架构

| 层 | 技术 | 说明 |
|---|---|---|
| 核心库 | 纯 Rust（`scanking-core`） | 检测、矫正、滤镜、PDF、OCR、文档存储，自带完整测试 |
| 应用壳 | Tauri 2 | 桌面窗口、Android JNI、原生菜单、文件/分享/打开命令 |
| 前端 | 原生 HTML / CSS / JavaScript | 无框架、无 `package.json`、无构建步骤 |
| OCR | PaddleOCR v4 ONNX + `tract-onnx` | 模型随应用打包，首次使用自动安装 |
| 图像处理 | `image` / `imageproc` / `rayon` | 无 OpenCV、无原生动态库 |

- Rust workspace 包含两个成员：`core` 与 `src-tauri`。
- 根 `Cargo.toml` 已配置开发期优化与 Release 的 LTO / `codegen-units=1` / `strip` / `opt-level="z"`。
- `core` 默认启用 `ocr` feature；若不需要 OCR 可用 `--no-default-features` 构建。

## 安装与依赖

### 平台与运行环境

| 用途 | 要求 |
|---|---|
| 桌面开发/运行 | Windows 10/11；Rust stable（建议 ≥ 1.77）；Visual Studio Build Tools“使用 C++ 的桌面开发” |
| Android 构建 | Android Studio（SDK Platform 34+、Build-Tools、NDK side by side、Command-line Tools、Platform-Tools）；JDK 17 |
| 环境变量 | `ANDROID_HOME`、`NDK_HOME`、`JAVA_HOME`；脚本会自动设置 `ANDROID_NDK_HOME` / `ANDROID_NDK_ROOT` |
| Rust targets | `aarch64-linux-android`、`armv7-linux-androideabi`、`i686-linux-android`、`x86_64-linux-android` |
| Tauri CLI | `cargo install tauri-cli --version "^2"`（构建脚本会优先下载预编译 CLI） |
| 前端 | 无 Node/npm 依赖，直接修改 `ui/` 下的静态文件即可 |

仓库中没有 `rust-toolchain` 文件，使用当前 stable 工具链即可；若遇到新版依赖要求更高的 rustc，执行 `rustup update`。

### 获取源码与 OCR 模型

```powershell
git clone <仓库地址> ScanKing
cd ScanKing

# 下载 PaddleOCR v4 模型（约 16 MB，从 PyPI rapidocr-onnxruntime 提取）
powershell -ExecutionPolicy Bypass -File scripts\fetch_models.ps1
```

模型放入 `ui/models/`：`det.onnx`、`rec.onnx`、`cls.onnx`（可选）与 `keys.txt`（随仓库提供）。`*.onnx` 被 `.gitignore` 忽略，重新克隆后需再次下载或在打包时由构建脚本下载。不下载模型也能使用扫描、滤镜和 PDF 功能，只是 OCR 会提示未安装。

## 配置方式

### 应用与权限配置

| 配置项 | 文件 | 当前值 / 说明 |
|---|---|---|
| 产品名 / 版本 / ID | `src-tauri/tauri.conf.json` | `ScanKing` / `0.1.6` / `com.ng.scanking` |
| 主窗口 | `src-tauri/tauri.conf.json` | 标题“扫描王 ScanKing”，`430×880`，可缩放 |
| 资产协议 | `src-tauri/tauri.conf.json` | `protocol-asset` 开启，scope 为 `$APPDATA/**` |
| 前端目录 | `src-tauri/tauri.conf.json` | `frontendDist: "../ui"`，静态资源无需构建 |
| 权限 | `src-tauri/capabilities/default.json` | `core:default`、`dialog:default`、`opener:default`；允许打开 `$APPDATA/**` 路径 |

### 用户可调设置

| 设置 | 位置 | 默认值 / 范围 |
|---|---|---|
| 主题 | 前端 `localStorage.theme` | `dark` / `light`；未设置时跟随系统 `prefers-color-scheme` |
| 黑白滤镜参数 | `BwParams` + 编辑器滑块 | 预设：柔和 `(-20,10,-30)`、经典 `(0,0,0)`、高对比 `(30,0,10)`；每项 `-50 ~ 50` |
| PDF 质量 | 导出弹窗滑块 | `50 ~ 95`，默认 `85`；后端校验范围 `30 ~ 95` |
| PDF 模式 | 导出弹窗 | `fit`（按页面自适应）或 `a4`（A4 居中，18pt 边距） |
| OCR 参数 | `core/src/ocr.rs` | `DET_SIZE=960`、`DET_THRESH=0.30`、`BOX_SCORE_THRESH=0.45`、`REC_H=48`、`CLS_W=192` |
| 检测与质量 | `core/src/detect.rs`、`core/src/quality.rs` | 检测缩图长边 `600`；低置信阈值 `0.45`；失焦阈值 `80.0` |
| 图像尺寸/编码 | `core/src/store.rs` | 导入长边 `3200`、预览 `1600`、缩略图 `420`；JPEG 质量原图 `92`/工作图 `88`/预览 `82`/缩略图 `78` |
| 相机 | `ui/app.js` | `facingMode: environment`，理想分辨率 `2560×1440`，视频帧 JPEG `0.93` |
| 手势 | `ui/app.js` | 缩略图长按 `420ms`（容差 `10px`）、页面菜单长按 `520ms`、批量选择边缘 `48px`、排序边缘 `56px`、预览滑动 `56px`、双击间隔 `320ms`、缩放 `1×–4×` |

文档级状态（标题、标签、页面顺序、滤镜、四角、旋转、黑白参数、OCR 与处理状态等）保存在应用数据目录的 `library/` 下，每个文档一个 `meta.json`，没有独立的用户配置面板。

### 构建脚本参数

```powershell
# build.bat 是双击入口；底层脚本参数如下
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build_apk.ps1 `
  -Release -Target aarch64
```

- `-Release`：构建 Release 包（默认 Debug，可安装）；Release 启用 LTO 与体积优化。
- `-Target`：`aarch64`（默认）、`armv7`、`i686`、`x86_64`、`all`。
- `-Reinit`：删除并重新初始化 `src-tauri/gen/android`。
- `-NoMirror`：不使用国内 Gradle/Maven/rustup 镜像。
- 脚本会自动拉取 Rust target 与 Tauri CLI、下载模型、初始化 Android 工程、配置相机权限/FileProvider/返回行为、生成图标并打补丁；日志写入 `scripts/build.log`。

## 使用示例

### 命令速查

```powershell
# 桌面开发（手机比例窗口，可调试全部功能）
cargo tauri dev

# Android 真机调试 / 打包
cargo tauri android dev
cargo tauri android build --apk

# 一键构建 APK（产物复制到项目根目录）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build_apk.ps1 -Release -Target aarch64

# 核心库测试
cargo test -p scanking-core

# OCR 端到端测试（先下载模型并准备含 "Hello 123" 的测试图）
$env:SK_MODELS = "ui\models"; $env:SK_OCR_IMG = "测试图.png"
cargo test -p scanking-core --test ocr_e2e -- --nocapture
```

Windows 用户也可直接双击 `build.bat` 构建 Debug APK。

### 典型扫描流程

1. 在文档库点击 `+` 新建扫描（或在文档中点“添加页”）。
2. 拍照或从相册/文件选择图片；支持连续拍摄，导入后页面会在后台处理并自动刷新。
3. 打开页面进入预览；点击“编辑”进入编辑器。
4. **裁剪阶段**：检查自动识别的四角；拖动角点、边中点或整个四边形微调；可旋转预览，点“下一步”应用。
5. **滤镜阶段**：选择滤镜（默认黑字红章）；黑白滤镜可切换预设或调整参数；按住图片查看原图对比；点“完成”。
6. 返回文档详情，可执行 OCR、批量操作、证件拼页或导出 PDF。

### 批量整理页面

1. 打开文档 → 文档菜单 → 选择“批量旋转页面 / 批量移动页面 / 批量修改滤镜”。
2. 在页面网格上滑动选择多页（边缘自动滚动）。
3. 底部选择目标操作：顺/逆时针 90°、目标文档或滤镜类型。
4. 也可以在页面网格上长按缩略图直接拖动排序。

### OCR 与导出

1. 文档菜单选择“全文识别”或页面菜单选择“识别文字”；首次会自动安装 OCR 模型。
2. 在文档库搜索框输入标题、标签或识别到的文字即可检索。
3. 文档详情点“导出 PDF”，选择 `fit`/`a4` 与质量后导出；导出成功后可“打开 PDF”“分享”或“查看保存位置”。
4. Android 可在页面菜单“保存图片到相册 / 分享图片”；Windows 图片保存在 `%USERPROFILE%\Pictures\ScanKing`。

## 目录结构

```text
ScanKing/
├─ Cargo.toml                    # Rust workspace + 构建 profile
├─ build.bat                     # Windows 双击构建 APK 入口
├─ app-icon.png                  # Tauri 图标源图
├─ README.md
├─ LICENSE
├─ core/                         # 纯 Rust 核心库 scanking-core
│  ├─ Cargo.toml
│  ├─ src/
│  │  ├─ lib.rs                  # 模块出口
│  │  ├─ detect.rs               # 边缘检测 + 亚像素角点精化
│  │  ├─ quality.rs              # Laplacian 失焦检测
│  │  ├─ geometry.rs             # 四边形、单应矩阵、透视矫正
│  │  ├─ resize.rs               # Catmull-Rom / box 缩放
│  │  ├─ filters.rs              # 六种滤镜、BwParams、Sauvola、USM
│  │  ├─ idcard.rs               # 证件拼页
│  │  ├─ pdf.rs                  # PDF 1.4 直写
│  │  ├─ ocr.rs                  # tract + PaddleOCR
│  │  └─ store.rs                # 文档库、页面缓存、导入/导出
│  ├─ examples/bwred_debug.rs
│  └─ tests/
│     ├─ pipeline.rs
│     └─ ocr_e2e.rs
├─ src-tauri/                    # Tauri 2 应用壳与命令层
│  ├─ Cargo.toml
│  ├─ build.rs
│  ├─ tauri.conf.json
│  ├─ capabilities/default.json
│  ├─ icons/                     # 由 app-icon.png 生成
│  └─ src/
│     ├─ main.rs                 # 桌面入口
│     ├─ lib.rs                  # 命令注册、入口、Windows 菜单
│     └─ android.rs              # Android JNI：分享 / 打开 / 相册
├─ ui/                           # 原生前端，无构建步骤
│  ├─ index.html
│  ├─ app.js
│  ├─ style.css
│  └─ models/                    # det/rec/cls.onnx（脚本下载）+ keys.txt（随仓库）
├─ scripts/
│  ├─ build_apk.ps1              # 一键 Android 构建
│  ├─ fetch_models.ps1           # Windows 模型下载
│  ├─ fetch_models.sh            # macOS/Linux 模型下载
│  └─ ocr_test.ps1               # OCR 测试辅助
└─ docs/                         # README 使用的 SVG 图示
   ├─ hero.svg
   ├─ screens.svg
   └─ flow.svg
```

忽略项：`target/`、`src-tauri/gen/`、`node_modules/`、`*.apk`、`*.log`、`*.keystore`、`keystore.properties`、`*.onnx` 等。

## 常见问题与注意事项

- **数据存在哪里？** 文档库位于应用数据目录下的 `library/`（Android 为应用私有目录 `/data/data/com.ng.scanking/`），PDF 导出到 `library/exports/`。应用退出不会上传任何数据。
- **会联网吗？** 运行时不会。网络访问只发生在构建/辅助阶段：下载 OCR 模型、安装 Rust/Tauri CLI、拉取 Gradle/Maven 依赖。
- **支持哪些图片格式？** 导入实际只接受 **JPEG 与 PNG**。系统选择器可能列出 webp/bmp/tiff/gif，但这些格式会被核心层拒绝，请先转换。
- **OCR 模型找不到 / 识别失败？** 运行 `scripts/fetch_models.ps1` 下载模型后重新打包；首次识别会自动安装内置模型。模型损坏时后端会清理并提示再点一次识别。OCR 为纯 CPU 推理，中端手机约 3–10 秒，桌面约 1–2 秒。
- **相机预览黑屏？** 确认已配置 Android 相机权限与 `MainActivity`。若 WebView 不放行 `getUserMedia`，界面会自动提供“系统相机拍摄 / 相册导入”备用入口。
- **分享和保存的平台差异**：系统分享面板仅 Android 可用；Windows 可保存图片到 `Pictures\ScanKing` 并用“打开”查看；其他平台相关操作会返回不支持提示。Android 分享依赖 Tauri FileProvider 的 `root-path`，不要注册第二个同类 provider。
- **页面显示“处理中”怎么办？** 处理中的页面不能编辑、批量旋转/移动/改滤镜。请等待后台任务完成；连续拍摄由 `page_processing` 锁串行化，不会丢失页面。
- **低置信度 / 拍糊提示会阻断吗？** 不会。它们只是 toast 提醒，仍可继续编辑与导出；建议手动检查裁剪框或重拍以获得更好效果。
- **Gradle 下载慢（国内网络）？** 在 `src-tauri/gen/android/build.gradle.kts` 的 `repositories` 中于 `google()`、`mavenCentral()` 前加入腾讯镜像 `maven("https://mirrors.cloud.tencent.com/nexus/repository/maven-public/")`；Gradle 本体可在 `gradle-wrapper.properties` 中替换 `services.gradle.org` 为 `mirrors.cloud.tencent.com/gradle`。也可用 `-NoMirror` 关闭脚本的镜像替换。
- **图标怎么改？** 替换 `app-icon.png` 后运行 `cargo tauri icon app-icon.png`，或重新运行构建脚本（自动执行，失败仅警告）。
- **Release 签名**：首次 Release 构建会生成 `scanking.keystore` 与 `src-tauri/gen/android/keystore.properties`，二者已被 gitignore；后续更新必须沿用同一签名，升级前请备份。
- **原生菜单**：Windows 桌面窗口提供“文件 / 编辑 / 视图 / 帮助”菜单，可新建扫描、添加页、返回、编辑页面、缩放预览与切换主题；没有传统键盘快捷键，均通过菜单项触发。

## 测试

核心库自带完整测试，覆盖检测精度、透视矫正、滤镜管线、存储流程与 PDF 结构：

```powershell
cargo test -p scanking-core
```

OCR 端到端测试需先下载模型并准备测试图片（见“命令速查”）。

## 致谢

- [Tauri](https://tauri.app) — 跨平台应用框架
- [tract](https://github.com/sonos/tract) — 纯 Rust ONNX 推理引擎
- [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) / [RapidOCR](https://github.com/RapidAI/RapidOCR) — OCR 模型（Apache-2.0）
- [image-rs](https://github.com/image-rs/image) / imageproc — Rust 图像处理生态

欢迎 Issue 和 PR。

## 法务说明

- 本项目为功能同类的原创实现，代码全部原创；请勿使用他人商标（名称/图标）发布。
- OCR 模型来自 PaddleOCR（Apache-2.0），字典文件 `ui/models/keys.txt` 同属其发行内容。
- 本项目采用 MIT 许可。
