# 极跃服务器管家 · iOS 版（IPA）

把 Windows 桌面版 `宝塔SSL批量续期 v2.9.8` 的**全部功能**迁移到苹果手机，苹果风格移动版面，可编译安装为 IPA。

---

## 一、功能（与 Windows 版 1:1）

| 模块 | 功能 |
| :--- | :--- |
| 🏠 站点管理 | 站点列表、建站（幂等）、删站、站点设置、域名管理、伪静态、目录、FTP/数据库同建 |
| ⚡ SSL 全流程 | 一键申请（ACME v2）、续期、下载证书、部署、强制 HTTPS、证书状态/有效期、从已建站点选域名 |
| ▤ 数据库在线管理 | 部署 PHP 网关、表结构/数据浏览、SQL 执行、分页导出、用户权限、运行状态、phpMyAdmin 直达 |
| 🌐 域名管理 | 全站域名汇总、SSL 绑定状态 |
| ⚙ 更多 | 文件管理、防火墙、计划任务、面板档案、配置、跨机同步、日志、诊断 |

- **签名算法逐字节对齐**：JS 版 MD5 / `request_token` / xor_b64 与 Python 版对拍验证一致（6 组用例 + token + 往返）。
- **后端全功能链路**：26/26 端到端测试全绿（真实验签 mock 面板）。

## 二、架构

```
ios-app/
├── www/                          # WebView 前端（苹果风格移动 UI + 全部原界面逻辑）
│   ├── index.html                # 由 webui.html 注入 iOS 适配 CSS/JS 生成
│   └── js/
│       ├── jy-http-bridge.js     # 原生 HTTP 插件桥接
│       ├── bt-core.js            # MD5 签名 / 请求 / 配置加密 / 原生 HTTP 抽象层
│       ├── bt-manager.js         # 95 个 op 全功能实现
│       ├── acme.js               # ACME v2 引擎（WebCrypto RS256 + CSR 手工 DER 编码）
│       └── bt-api.js             # 本地 API 路由桥接（替代 Python HTTP 服务）
├── native-plugins/jy-http/       # 自研零依赖原生 HTTP 插件
│   ├── Package.swift             # SPM 包（Capacitor 9）
│   └── Sources/JyHttpPlugin/     # Swift：URLSession 直连，允许自签证书，绕开 CORS
├── ios/App/                      # Capacitor 生成的 Xcode 工程
│   └── App.xcworkspace           # SPM 集成后的工程入口
├── build-ipa.sh                  # Mac 本地一键编译签名脚本
└── .github/workflows/build-ipa.yml# GitHub Actions 云编译
```

**关键设计**：iOS 不能跑 Python 服务，因此把 8154 行 Python 后端逻辑全部重写为 JS，在 WKWebView 里运行；面板请求走自研 Swift 原生 HTTP 插件（`URLSession`），彻底绕开 WKWebView 的 CORS 限制，并允许宝塔自签名证书。

## 三、编译 IPA（二选一）

> IPA 必须在 **macOS + Xcode** 环境编译签名。Windows 本机只完成了全功能代码与工程产出。

### 路径 A：Mac 本地一键编译

1. 把 `ios-app/` 整个目录拷到 Mac。
2. 安装 Xcode，登录 Apple ID（个人免费证书即可）。
3. 终端执行：

```bash
cd ios-app
DEV_TEAM=你的TEAMID bash build-ipa.sh
```

产物：`ios-app/build/ipa/极跃服务器管家.ipa`

### 路径 B：GitHub Actions 云编译（无需 Mac）

1. 把 `ios-app/` 推到 GitHub 仓库。
2. 在仓库 Settings → Secrets 配置：
   - `CERT_P12_BASE64`：开发证书 p12 的 base64
   - `CERT_PASSWORD`：p12 密码
   - `PROV_BASE64`：mobileprovision 的 base64
   - `TEAM_ID`：Apple 开发团队 ID
3. 在 Actions 页手动触发 `Build 极跃服务器管家 IPA`，结束后下载 artifact 里的 IPA。

## 四、安装到 iPhone

- **Xcode**：Devices and Simulators → 选中真机 → Add App… 选 IPA。
- **AltStore / 爱思助手**：自签名侧载安装。
- **TestFlight / App Store**：需付费开发者账号走正式分发。

> 个人免费证书签发的 IPA 有效期 7 天，需每周重签；付费开发者账号可签 1 年。

## 五、验证状态

| 检查项 | 结果 |
| :--- | :--- |
| JS 后端端到端（26 项） | ✅ 全绿 |
| MD5/签名/加密对拍 Python | ✅ 逐字节一致 |
| 原生 HTTP 插件 SPM 集成 | ✅ Package.swift 正确注入 |
| JS 模块语法 | ✅ 4/4 通过 |
| Xcode 工程配置 | ✅ 自动签名 / iOS 15+ / iPhone+iPad |
| 本机编译 IPA | ⚠️ 需 macOS + Xcode（Windows 环境不具备） |

版本基线：Windows 版 v2.9.8（2026-12-03）。
