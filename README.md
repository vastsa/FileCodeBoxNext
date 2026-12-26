# FileCodeBox Theme 2026 · Locker

为 [FileCodeBox](https://github.com/vastsa/FileCodeBox) 从零设计的前台 + 管理端，不沿用旧前端的任何逻辑。
主题目录名 **`2026`**。

```
┌──────────── 取 ────────────┐┌──────────── 寄 ────────────┐
│                            ││                            │
│     [A][7][K][2][Q]        ││            ( + )           │
│            (→)             ││    拖入 · 粘贴 · 点击       │
│                            ││                            │
│  ▸ 最近取件                 ││ 1 [天 小时 分钟 次 永久] 寄出 │
└────────────────────────────┘└────────────────────────────┘
 github.com/vastsa/FileCodeBox                        v2.10.2
```

## 设计

- **两扇柜门**：左「取」、右「寄」，正在用的那扇会变宽，移动端用底部开关切换
- **信号橙 `#FF5A1F` + 纸白 / 墨黑**：Geist / Geist Mono 字体，浅色、深色、跟随系统三种主题
- **能用版式表达的就不加文字**：图标代替标签，数字放大成主角，状态用色条和圆点表示
- **动效**：取件码翻牌、错误时抖动、上传时柜门被橙色逐渐填满；开启「减少动态效果」时自动关闭

## 前台

| 动作 | 方式 |
| --- | --- |
| 取件 | 在页面任意处直接打字、粘贴取件码或取件链接；输入 5 位后自动开柜；支持 E2EE 本地解密、包裹内单文件预览/流式 ZIP 与 P2P 直传接收 |
| 寄件 | 文件可拖到页面任意处、粘贴或点击选择；支持多文件**原生包裹**（附言 + 单码）与文本；可选**端到端加密 (AES-256-GCM)**、**阅后即焚**与 **P2P 直传**（一键回退存柜） |
| 预览 | 图片、视频、音频、PDF、Markdown、JSON、CSV 表格与**沙盒隔离 HTML**（`sandbox="allow-scripts"`，屏蔽同源凭据） |
| 终端 | 寄件门内置「终端快传」抽屉，一键复制 `curl -T` 上传、管道文本与 `/raw/` 直取命令 |
| 收件箱 | `/#/collect` 创建反向收件箱、`/#/drop/:code` 写隔离投递、`/#/box/:token` 箱主查看/封箱/流式 ZIP 打包 |
| PWA | 内置 Web Share Target（`public/sw.js`），可从系统分享菜单直接导入文件或文本到寄件门 |
| 回执 | 翻牌显示取件码，附二维码、取件链接和 `curl` 命令 |
| 历史 | 本机保存最近的取件、寄件与收件箱管理记录（E2EE 密钥不会写入本机历史） |

上传策略：开启分片时走分片上传（可断点续传，3 路并发）；S3 存储走预签名直传，失败时回退为经服务器中转；多文件默认创建原生包裹（失败时可回退）；其他情况直接上传。

## 管理端 `/#/admin`

- **总览**：便当格布局，健康度色条，点任一格直接跳到对应筛选
- **文件**：`单件 / 包裹 / 收件箱` 三标签管理；单件支持可组合筛选（状态 / 类型 / 健康度）、存成视图、点表头排序、批量续期、设为永久、设置次数、删除
- **详情抽屉**：状态说明、策略操作、文本/文件预览（E2EE 分享自动拦截明文预览）、标签和备注、编辑、时间线、存储信息
- **本地**：把 `data/local` 显示成一面储物柜墙，选中文件即可生成取件码
- **动态**：按天分组的操作时间线（支持包裹、收件箱与 Webhook 测试记录）
- **设置**：站点 / 寄存（含 P2P 开关与 ICE 服务器）/ 存储 / 安全 / **通知 (Webhook)**（含在线发送测试）/ **MCP 2.0**（7 工具清单与取件开关）/ 服务，只提交改过的字段，快捷键 ⌘S
- **⌘K**：跳转页面、按名称 / 取件码 / 内容搜索文件

## 页脚

默认显示可点击的 `github.com/vastsa/FileCodeBox`。
后端公开配置里只要带有 `footer_content`（HTML，前端会做白名单过滤），页脚就改用这段内容，同时「设置 → 站点」里会出现「页脚」字段，可在线编辑并持久保存。
原来固定在底部的 `page_explain`（寄件须知）改到寄件门里，点大小上限旁的盾牌图标才展开。

## 开发

```bash
pnpm install
FCB_BACKEND=http://127.0.0.1:12345 pnpm dev   # http://127.0.0.1:5175，接口自动代理到后端
node --test tests/crypto.test.ts               # 运行 Web Crypto E2EE 加解密单测
pnpm type-check
```

## 部署

```bash
# 作为后端主题（与 FileCodeBox 仓库同级目录）
pnpm build:theme          # 输出到 ../FileCodeBox/themes/2026
# 然后在管理端「设置 → 站点 → 主题目录」填入 themes/2026

# 前后端分离部署
VITE_API_BASE=https://box.example.com pnpm build   # 输出到 dist/
```

产物只包含 `index.html` 和 `assets/`；`pnpm build:theme` 会使用 `VITE_BASE=/themes/2026/` 将资源路径隔离在 `/themes/2026/assets/` 下（避免切换主题时与其它主题串台或 404，后端同时保留 `/assets/*` 兼容旧主题）。页面里的 `{{title}}`、`{{description}}` 等占位符由后端在返回页面时替换。

## 结构

```
src/
  lib/          http · api 类型 · crypto (E2EE) · p2p (WebRTC) · shareTarget (PWA) · preview · uploader · files · i18n · format
  stores/       session · prefs · site · history · ui
  components/   FilePreview · QrCode · FlapText · ExpiryPicker · FileGlyph · SideSheet · SiteFooter …
  views/public/ HomeView · PickupDoor · SendDoor · HistoryShelf · CollectCreateView · DropBoxView · CollectManageView
  views/admin/  Login · Shell · ⌘K · Overview · Files · FileSheet · Local · Activity · Settings
tests/
  crypto.test.ts
```

技术栈：Vue 3.5 · Vite 8 · Tailwind CSS 4 · TypeScript 5.9 · lucide · uqr · fflate
