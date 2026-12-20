# SM64 Co-op DX 模组社区

一个为 Super Mario 64 Co-op DX 玩家打造的模组分享网站，风格参考 [sm64coopdx.com](https://sm64coopdx.com)。前端为纯静态站点，通过 GitHub Actions 自动部署到 GitHub Pages；数据采用 Supabase 数据库共享，所有访客读写同一份数据。

网站: https://dedogbroxx.github.io/SM64CoopDX-Mod-Web/index.html

## 功能

- **13 种语言**：英/日/韩/西/法/德/意/葡/俄/荷/捷/波 + 简体中文/繁体语境，参考 coopdx 官方内置 11 种语言。点右上角 🌐 切换，设置保存到云端
- **注册 / 登录**：填写任意邮箱（QQ、163、Gmail 等均可）、昵称、密码（输入两次确认）、头像即可注册，无需邮箱验证码；密码 SHA-256 加盐哈希存储
- **自定义头像**：注册和资料编辑时可上传图片，自动居中裁剪为方形
- **个人中心**：修改昵称、头像、地区、状态、主页链接，查看和管理自己发布的模组
- **玩家主页链接**：个人资料可添加**无上限个链接**（B站、GameBanana、sm64coopdx.com、GitHub 等任意平台），点开即跳转，展示在自己的资料和他人主页
- **发布模组**：28 大分类。含原有 Mod、Lua、Romhack、Game、CS、动作集、Flood、音乐；**按 sm64coopdx 官方分类补全**独立分类：游戏模式、游戏模式关卡、自定义角色、带招式、指令（旧版）、DynOS、游戏修改器、WiddlePets、玩家修改器、招式、动画、画面/UI、整活、资源；以及独立来源分类 GitHub、GameBanana、sm64coopdx.com、其他网站、汉化、工具辅助。DEDogBroXX 的 9 个 Romhack + 1 个 CS mod 已归入独立的 GitHub 分类；支持**多个下载链接 + 多个 ZIP 文件上传**、**多张效果展示图**、**多段演示视频**（上传 MP4/WebM ≤50MB 或填 B 站/YouTube/直链）、**自定义封面**（上传或链接）、**超长简介（字数无上限）**、标签
- **安装教程**：首页顶部「如何安装 sm64coopdx」，含原版 Android、原版 PC、汉化版（Android & PC）三个下载源入口
- **文件存储**：优先上传 Supabase Storage（免费 1GB），上传失败自动回退为外链填写
- **个人设置**：国家、界面语言、时区（北京时间 / 东京 / 伦敦 / 纽约等 13 个时区），时间按所选时区显示
- **个人菜单**：点头像可编辑资料、设置、查看发布的模组、切换账号、退出登录、注销账号
- **关注与通知**：可关注其他玩家，对方发布新模组时左上角铃铛会收到提醒
- **浏览与发现**：分类筛选、关键词搜索、按最新/下载量/点赞/名称排序，模组详情、多文件下载、多图预览、视频播放（B 站/YouTube 内嵌播放器、直链视频播放器）、点赞、下载计数
- **搜索玩家**：探索区「搜玩家」按钮，输入昵称找到玩家，点进主页查看他发布的模组、关注他，可按模组数/粉丝数浏览
- **响应式设计**：适配桌面和手机，登录后自动隐藏登录/注册按钮

## 目录结构

```
.
├── index.html                  # 页面结构
├── assets/
│   ├── css/style.css           # 样式
│   ├── js/i18n.js              # 13 种语言包
│   └── js/app.js               # 交互逻辑 + Supabase 数据层
├── supabase-setup.sql          # 数据库建表脚本（首次执行）
├── supabase-upgrade-v2.sql     # 数据库升级脚本 v2（多语言/验证/多文件，第二次执行）
├── supabase-upgrade-v3.sql     # 数据库升级脚本 v3（玩家链接/官方mod迁移，第三次执行）
├── supabase-upgrade-v4.sql     # 数据库升级脚本 v4（模组视频字段 + mod-videos 存储桶，第四次执行）
├── .github/workflows/deploy.yml # GitHub Actions 部署配置
└── README.md
```

## 部署到 GitHub Pages

1. 在 GitHub 上新建一个仓库（例如 `sm64mods`）。
2. 把本项目文件推送到仓库的 `main` 分支：

   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```

3. 进入仓库 **Settings → Pages → Build and deployment**，将 **Source** 设为 **GitHub Actions**。
4. 推送后 `Deploy to GitHub Pages` 工作流会自动运行，完成后即可通过 `https://<用户名>.github.io/<仓库名>/` 访问。

也可以随时在仓库 **Actions** 页面手动点击 **Run workflow** 触发部署。

> 如果使用自定义域名，在仓库根目录添加 `CNAME` 文件（内容为域名），并在 Pages 设置中填写该域名即可。

## 数据说明（Supabase 共享版）

账号、头像、模组、通知数据都保存在 **Supabase 数据库**中，**所有访客共享同一份数据**——你发布的模组别人刷新就能看到。浏览器本地只保存"当前登录的是谁"（session id）。

### 数据库配置（四个 SQL，各执行一次）

1. 在 [Supabase](https://supabase.com) 创建免费项目
2. **SQL Editor → New query**，粘贴 `supabase-setup.sql` → **Run**（建 3 张基础表）
3. 再 **New query**，粘贴 `supabase-upgrade-v2.sql` → **Run**（新增多语言/多文件字段 + Storage 存储桶）
4. 再 **New query**，粘贴 `supabase-upgrade-v3.sql` → **Run**（新增玩家链接字段 + 官方 mod 分类迁移）
5. 再 **New query**，粘贴 `supabase-upgrade-v4.sql` → **Run**（新增 mods.videos 视频字段 + `mod-videos` 存储桶）
6. Project URL 和 publishable key 已写在 `assets/js/app.js` 顶部

> 四个脚本都可重复执行不报错。演示项目关闭了 RLS 让访客可读写；正式运营应配置 RLS 和服务端鉴权。
>
> 注：`supabase-upgrade-v2.sql` 里建的 `verify_codes` 验证码表已不再使用（注册已去掉验证码），留着不影响使用。
>
> v13 修复：登录/注册更稳——初始化事件绑定不再因页面缺少元素而中断（旧 index.html 会导致数据不加载、一直显示加载中、登录说账号不存在、重复注册）；登录/注册前自动同步云端最新用户列表；同邮箱多个历史账号也能按密码正确登录。**请务必覆盖更新 index.html**（本次必须同时更新 index.html 和 app.js，否则页面与脚本不匹配会出问题）。
>
> v12 更新：发布模组支持添加**视频**（多段）：可上传 MP4/WebM（单个 ≤ 50MB，存 `mod-videos` 桶）或粘贴 B 站 / YouTube / mp4 直链；详情页自动用内嵌播放器/视频播放器展示。请执行 `supabase-upgrade-v4.sql`（SQL 执行顺序第 5 步）。未执行时前端会自动跳过视频字段保证发布不失败，但视频不会保存。
>
> v11 更新：新增 sm64coopdx 官方 mod 分类（共 28 个分类）、新增「汉化」「工具辅助」分类、邮箱不再限 QQ（任意邮箱均可注册登录）。本次只改前端，无需重新执行 SQL。
>
> v10 更新：新增了 `links` 字段与官方 mod 分类迁移，请执行 `supabase-upgrade-v3.sql`（见上方 SQL 执行顺序第 4 步）。前端也内置了自动迁移兜底，即使暂时不跑 SQL 也能正常显示。

### 说明

- 首页内置 DEDogBroXX 的 9 个 Romhack + 1 个 CS 模组作品，归入独立的 **GitHub** 分类，下载链接指向各自的 GitHub 仓库（首次加载自动写入数据库；旧数据会自动迁移到 GitHub 分类）
- 关注通知：注册 A、B 两个账号 → A 关注 B → 用"切换账号"切到 B 发布模组 → 切回 A 即可看到铃铛提醒（跨设备同样有效）
- 文件上传走 Supabase Storage（`mod-files` 存 ZIP、`mod-images` 存图片、`mod-videos` 存视频），单个文件上限 50MB；上传失败会自动让你改填外链（视频建议大文件直接填 B 站/直链）
- 静态资源带 `?v=13` 版本号避免 CDN 缓存；更新 JS/CSS 后请同步递增 `index.html` 里的版本号
- 免费版 Supabase 项目若连续 7 天无人访问会暂停，数据不丢，进后台点 Resume 即可恢复

## 提示

- 本站为非官方社区演示项目，与 Nintendo 无关联。
- 演示项目关闭了 RLS、密码哈希在前端处理，安全性有限。正式运营请配置 RLS 策略、把鉴权与密码哈希移到服务端，切勿公开 `service_role` 密钥。
