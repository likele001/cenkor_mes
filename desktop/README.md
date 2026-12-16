# CenkorMES 车间客户端（桌面壳）

CenkorMES 的桌面客户端，Tauri 2 + Rust。一个 exe 同时承担两种现场角色：

| 模式 | 用途 | 启动方式 |
| --- | --- | --- |
| 看板 board | 车间大屏 / 电视，只读展示 | 默认 |
| 工位 station | 报工、扫码、质检 | 启动参数 `--mode=station` |

壳不含业务逻辑。页面来自 `frontend-admin-pro` 的构建产物，数据来自 `backend`。三端必须配套，改了前端页面就该重新打包。

## 目录结构

```
desktop/
├── src-tauri/
│   ├── src/
│   │   ├── main.rs          # 入口，初始化窗口与托盘
│   │   ├── lib.rs           # Tauri 应用构建、IPC 注册
│   │   ├── cmd.rs           # IPC 命令：配置读写、令牌、心跳、日志
│   │   ├── mode.rs          # 看板 / 工位模式判定
│   │   └── sys/             # 自启、配置、设备指纹、日志、看门狗
│   ├── capabilities/        # IPC 权限声明
│   ├── icons/               # 应用图标
│   ├── Cargo.toml
│   └── tauri.conf.json
├── build.ps1                # Windows 一键构建
└── build.sh                 # Linux / macOS 一键构建
```

## 构建

### 前置环境

- Node.js 18+（前端构建）
- Rust stable，用 [rustup](https://rustup.rs) 装
- Tauri CLI：`cargo install tauri-cli --version "^2"`
- Windows 10/11 x64 构建 Windows 包；Linux / macOS 只能出各自平台的包，交叉编译 Windows 需要额外配置

### 一键构建

Windows PowerShell：

```powershell
.\desktop\build.ps1
```

Linux / macOS：

```bash
chmod +x desktop/build.sh
./desktop/build.sh
```

脚本按顺序做三件事：

1. 进 `frontend-admin-pro` 执行 `npm ci`（首次）与 `npm run build`
2. 把 `dist/` 内容复制到 `desktop/frontend-dist/`，这是 `tauri.conf.json` 里 `frontendDist` 指向的静态资源根
3. 进 `desktop/src-tauri` 执行 `cargo tauri build`

产物落在 `desktop/src-tauri/target/release/bundle/`：

- `nsis/CenkorMES Board_<版本>_x64-setup.exe` —— 安装包，发给现场
- `cenkor-mes-station.exe` —— 免安装裸程序

### 把服务器地址编进包

官方发行版靠这个做到装机零输入：打包时把地址写死进 exe，安装后激活页自动填好并锁定，现场只需输激活码。

打包脚本默认自动注入 `https://admin.mes.cenkor.site`，正常构建即得零输入包：

```powershell
.\desktop\build.ps1
```

```bash
./desktop/build.sh
```

换服务器时显式传参覆盖默认值（bash 侧也可用环境变量 `CENKOR_MES_SERVER` 覆盖）；要编「不注入、激活页手填」的开源版，显式传空串：

```powershell
.\desktop\build.ps1 -Server https://mes.example.com
.\desktop\build.ps1 -Server ""
```

```bash
./desktop/build.sh -u https://mes.example.com
./desktop/build.sh -u ""
```

实现是编译期常量：`src-tauri/src/cmd.rs` 的 `build_server` 用 `option_env!("CENKOR_MES_SERVER")` 读取，`build.rs` 声明了 `rerun-if-env-changed` 保证改地址会触发重编。由此带来的三条约束：

- 地址和 exe 绑定，换服务器必须重新打包
- 不传参数会自动注入默认官方地址；要编地址为空的包（开源版行为），显式传空串 `-Server ""` / `-u ""`
- 已激活的机器以本机 `config.json` 保存的地址为准，优先级高于编译期地址

地址值会削掉结尾的 `/`，写 `https://mes.example.com/` 和 `https://mes.example.com` 等价。

### 手动构建

```bash
cd frontend-admin-pro && npm ci && npm run build
rm -rf ../desktop/frontend-dist && cp -r dist ../desktop/frontend-dist
cd ../desktop/src-tauri && cargo tauri build
```

### 版本号

`Cargo.toml` 与 `tauri.conf.json` 的 `version` 要一致，安装包文件名取自后者。升版本时两处一起改。

### Windows 构建常见问题

**报 `dlltool.exe` 找不到、`linker not found`**

`rustup` 默认装的 `stable-x86_64-pc-windows-gnu` 工具链本身不带 MinGW 的 `dlltool.exe`、`ar.exe`、`windres.exe`，构建 Rust 依赖时会直接失败。二选一：

- 换 MSVC 工具链（推荐，最省事）：装 Visual Studio Build Tools，勾选「使用 C++ 的桌面开发」，再执行 `rustup default stable-msvc`
- 继续用 GNU：装 [winlibs](https://winlibs.com/) 的 MinGW-w64，把解压后 `mingw64\bin` 加进 `PATH`

**release 编译崩溃 `STATUS_STACK_BUFFER_OVERRUN (0xc0000409)`**

通常是可用内存不够，编译器在链接阶段栈溢出。`Cargo.toml` 的 `[profile.release]` 已经用 `lto = "thin"`、`codegen-units = 16` 换取更低的内存峰值；还是崩就再降并行度：

```powershell
$env:CARGO_BUILD_JOBS=1
$env:RUST_MIN_STACK=33554432
npx tauri build
```

**杀毒软件拦构建**

360、火绒一类会拦构建脚本和 NSIS 打包器的临时解压，表现为 `拒绝访问 (os error 5)`。把工程目录加进信任区，或者直接重跑一次，缓存落盘后一般就能过。

**`cargo tauri` 命令不存在**

说明 Tauri CLI 是从 npm 装的而不是 `cargo install`。用 `npx tauri build` 代替，构建脚本里已经处理过这个差异。

## 安装说明（Windows）

发布出去的包**没有购买代码签名证书**，所以 Windows 第一次运行时会拦一下。这不是报毒，是 SmartScreen 对所有「未签名 + 没有下载量记录」的新程序的默认动作，属于正常现象。

### 被拦截时怎么继续

蓝色窗口标题是「Windows 已保护你的电脑」，底下写着「Microsoft Defender SmartScreen 阻止了无法识别的应用启动」。

**安装包**（`CenkorMES Board_x.x.x_x64-setup.exe`）：

1. 点左下角的「更多信息」，会展开一段说明并多出一个按钮
2. 点「仍要运行」
3. 正常进入安装向导

**免安装版**（`cenkor-mes-station.exe`）：右键 → 属性 → 最下面勾选「解除锁定」→ 确定。之后双击直接就开，不再询问。

每台机器只需要处理一次。

### 核对文件完整性

下载后建议先核对哈希：既确认传输没损坏，也能防止文件被替换成捆绑了别的东西的版本。和发布页给出的值一致再运行。

Windows PowerShell：

```powershell
Get-FileHash ".\CenkorMES Board_x.x.x_x64-setup.exe" -Algorithm SHA256
```

Linux / macOS：

```bash
shasum -a 256 "CenkorMES Board_x.x.x_x64-setup.exe"
```

v0.1.0 修复窗口按钮版的实测值：

```
CenkorMES Board_0.1.0_x64-setup.exe  6d3ce934cb59dc283cda6130dc91aa2926a64d6a59259592a4d244e98ca12d38
cenkor-mes-station.exe               74d885ed4907b2005ef32e7e0864e0a99d9bd1e84d8e5210174bb9134566f6a9
```

> 重新编译后哈希一定会变，发新版时记得同步更新这里，否则别人核对会对不上。

### 安装包和免安装版怎么选

| | 安装包 setup.exe | 免安装 exe |
| --- | --- | --- |
| 安装位置 | 当前用户目录，不需要管理员 | 放哪都行，拷走就能用 |
| 快捷方式 | 自动创建桌面与开始菜单 | 需要自己建 |
| 卸载 | 控制面板正常卸载 | 删掉文件即可 |
| 升级 | 覆盖安装 | 直接替换 exe |
| 配置与日志 | `C:\ProgramData\CenkorMES\station\` | 同左 |
| 适合 | 现场长期使用、需要卸载入口 | 临时试用、批量部署、U 盘带走 |

两种都是同一个程序，配置和日志路径也一样，可以随时换。

### 分发给别人的建议

- 别只丢一个裸 exe，先打成 zip 再发（GitHub Releases 支持直接拖 zip 上传）。压缩包本身不会被拦，解压后第一次运行才拦一次。
- 发布说明里把上面「被拦截时怎么继续」那段抄过去。不然使用者看到一个蓝色的「Windows 已保护你的电脑」，第一反应是这软件有病毒。
- 想彻底去掉这个提示，只有两条正路：买代码签名证书（一年几千元），或者给开源项目申请 [SignPath Foundation](https://signpath.org/) 的免费签名。除此之外任何「跳过 SmartScreen 检测」的方案都不要用，那类手段本身就会被杀软判定为恶意。

## 窗口操作

窗口是无边框的，标题栏由界面自绘，右上角三颗按钮：

- **—** 最小化到任务栏
- **□** 最大化，再点一次还原
- **×** 收进系统托盘，**不会退出进程**

要真正退出：右键任务栏托盘区的程序图标 → 退出。

> 无边框窗口在 Windows 上会丢失 `WS_MINIMIZEBOX` / `WS_MAXIMIZEBOX` 样式位，系统会静默忽略最小化和最大化请求——命令返回成功但窗口不动，表现就是「按钮点了没反应」。`lib.rs` 在窗口创建后手动补回这两个标志位，改代码时不要删掉这段。
>
> 同样的坑：`MessageBoxW` 传空父句柄会生成一个存在但不可见的模态对话框，把 IPC 通道堵死，之后所有按钮一起失灵。所以关闭动作不要弹任何系统对话框。

## 首次运行

1. 填写服务器地址，例如 `https://mes.example.com`，不带结尾斜杠
2. 填写激活码，在管理端「系统管理 → 桌面设备」新建后取得
3. 激活成功即写入本机 `token.dat`，之后开机自动进看板

激活码绑定机器指纹（主板 UUID 一类重装系统才变的标识）。换机或换主板后，需要在管理端重置绑定再重新激活。

## 关于激活码

激活不是收费门槛。看板接口要求登录态，激活码的作用是把「账号密码」换成一台机器的长期令牌，让大屏断电重启后不用人工登录。自部署时你本身就是管理员，自己给自己生成激活码即可，数量不限。

## 现场部署要点

- 首次安装会被 SmartScreen 拦一次，处理办法见上文「安装说明（Windows）」。
- Win10/11 自带 WebView2；Win7/8 需先装 WebView2 Evergreen 运行时。
- 看板机建议关掉系统休眠与自动更新重启，壳自带看门狗，进程异常退出会拉起重启。
- 大屏分辨率建议 1920×1080 及以上，缩放设为 100%。

## 许可

AGPL-3.0，见仓库根目录 `LICENSE`。
