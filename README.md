# SM64 Co-op DX 模组社区

一个为 Super Mario 64 Co-op DX 玩家打造的模组分享网站，风格参考 [sm64coopdx.com](https://sm64coopdx.com)。纯静态站点，通过 GitHub Actions 自动部署到 GitHub Pages。

网站:
https://dedogbroxx.github.io/SM64CoopDX-Mod-Web/index.html

## 功能

- **注册 / 登录**：注册仅支持 QQ 邮箱（`@qq.com`），密码使用 SHA-256 加盐哈希后存储
- **自定义头像**：注册和资料编辑时可上传图片，自动居中裁剪为方形
- **个人中心**：修改昵称、头像，查看和管理自己发布的模组
- **发布模组**：支持 7 大分类（Mod、Lua 模组、Romhack、Game 模组、CS 模组、动作集模组、Flood），可填写版本、简介、下载链接、封面链接和标签
- **个人菜单**：点头像可编辑资料、地区、状态，查看发布的模组，切换账号、退出登录、注销账号
- **关注与通知**：可关注其他玩家，对方发布新模组时左上角铃铛会收到提醒
- **浏览与发现**：分类筛选、关键词搜索、按最新/下载量/点赞/名称排序，模组详情、点赞、下载计数
- **响应式设计**：适配桌面和手机，登录后自动隐藏登录/注册按钮

## 目录结构

```
.
├── index.html                  # 页面结构
├── assets/
│   ├── css/style.css           # 样式
│   └── js/app.js               # 全部交互逻辑与数据存储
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

## 数据说明

本站是**纯前端演示站点**，所有账号、头像和模组数据都保存在浏览器的 `localStorage` 中：

- 数据只存在于当前浏览器，不会同步到服务器或其他设备
- 清除浏览器数据会导致账号和模组丢失
- 首页内置 DEDogBroXX 的 9 个 Romhack + 1 个 CS 模组作品，下载链接指向各自的 GitHub 仓库
- 旧版示例 mod（Agent X、StarHacker 等）会在每次加载时自动清除，无需手动处理
- 静态资源带 `?v=4` 版本号，避免浏览器/CDN 缓存导致看不到新版；若更新了 JS/CSS，同步递增这个版本号即可
- 关注通知需体验完整流程：注册 A、B 两个账号 → A 关注 B → 用"切换账号"切到 B 发布模组 → 切回 A 即可看到铃铛提醒

如需真正多人共享，可把 `assets/js/app.js` 中的存储层替换为 [Supabase](https://supabase.com)、[Firebase](https://firebase.google.com) 或自建后端 API。用户表结构（`id / name / email / passwordHash / avatar / createdAt`）和模组表结构（`id / authorId / category / title / desc / download / cover / tags / downloads / likes / createdAt`）已经定义好，可直接迁移。

## 提示

- 本站为非官方社区演示项目，与 Nintendo 无关联。
- 实际运营时请接入后端并将密码哈希改为服务端处理，避免在前端存储敏感信息。
