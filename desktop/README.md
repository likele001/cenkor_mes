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

## 首次运行

1. 填写服务器地址，例如 `https://mes.example.com`，不带结尾斜杠
2. 填写激活码，在管理端「系统管理 → 桌面设备」新建后取得
3. 激活成功即写入本机 `token.dat`，之后开机自动进看板

激活码绑定机器指纹（主板 UUID 一类重装系统才变的标识）。换机或换主板后，需要在管理端重置绑定再重新激活。

## 关于激活码

激活不是收费门槛。看板接口要求登录态，激活码的作用是把「账号密码」换成一台机器的长期令牌，让大屏断电重启后不用人工登录。自部署时你本身就是管理员，自己给自己生成激活码即可，数量不限。

## 现场部署要点

- 安装包未做代码签名，Windows SmartScreen 会提示「已保护你的电脑」，点「更多信息 → 仍要运行」。
- Win10/11 自带 WebView2；Win7/8 需先装 WebView2 Evergreen 运行时。
- 看板机建议关掉系统休眠与自动更新重启，壳自带看门狗，进程异常退出会拉起重启。
- 大屏分辨率建议 1920×1080 及以上，缩放设为 100%。

## 许可

AGPL-3.0，见仓库根目录 `LICENSE`。
