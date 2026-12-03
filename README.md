# 每日要闻 · 云端版

每天 08:00 在 GitHub Actions 里抓取新闻、整理成「国内 / 国外」两栏，发布成静态网页。手机随时打开，**电脑不用开机**。

```
cloud/
├─ run.mjs              入口：最多重试 3 次，避免一次网络抖动就整天没有页面
├─ build.mjs            构建：抓取 → 整理 → 渲染 → 写 docs/
├─ feeds.mjs            18 个 RSS 源 + 解析
├─ curate.mjs           DeepSeek 模型整理（无 Key 时退回关键词排序）
├─ render.mjs           手机优先的页面：单日页、首页、归档、manifest
├─ assets/              主屏幕图标
└─ .github/workflows/   每天 08:00（北京时间）自动构建并发布
```

## 五步上线

1. **建仓库**：在 GitHub 新建一个仓库（建议 Public），把 **本目录里的内容**（含隐藏的 `.github/`）推到仓库根目录：

   ```bash
   cd cloud
   git init && git add -A && git commit -m "daily news"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```

2. **（可选，但强烈建议）配模型**：到 [platform.deepseek.com](https://platform.deepseek.com) 创建 API Key，然后在仓库 `Settings → Secrets and variables → Actions` 里新建 secret：`DEEPSEEK_API_KEY`。
   没有这个 Key 也能跑：退出关键词排序，标题保留原文（英文条目不会翻译）。

3. **开 Pages**：仓库 `Settings → Pages → Build and deployment`，Source 选 **Deploy from a branch**，Branch 选 `main`、目录选 **/docs**，保存。

4. **跑一次**：仓库 `Actions → daily-news → Run workflow`。约 1 分钟后 `docs/` 会被提交，Pages 给出地址：`https://<用户名>.github.io/<仓库名>/`。

5. **手机上用**：iPhone 用 Safari 打开这个地址 → 底部「分享」→「添加到主屏幕」。之后从桌面图标打开，是全屏、无地址栏的效果。

## 每天什么时候更新

工作流 cron 是 `0 0 * * *`（UTC），也就是北京时间 **08:00**。GitHub 的定时任务可能延迟几分钟到十几分钟，这是平台行为。

想改时间：编辑 `.github/workflows/daily-news.yml` 里的 cron（UTC 时间，北京时间减 8 小时）：

| 想要 | cron |
| --- | --- |
| 07:00 | `0 23 * * *` |
| 08:00 | `0 0 * * *` |
| 09:30 | `30 1 * * *` |

也可以在 `Settings → Secrets and variables → Actions → Variables` 里加 `NEWS_LIMIT`（每栏条数）和 `DEEPSEEK_MODEL`（默认 `deepseek-chat`）。

## 页面与数据结构

- `/` 或 `index.html` —— 今天的要闻
- `YYYY-MM-DD.html` —— 每天一页，永久保留，构成归档
- `archive.html` —— 全部日期
- `digest.json` —— 同一天的结构化数据，方便二次使用
- `manifest.webmanifest` —— 让「添加到主屏幕」以独立应用方式打开

每天一个 commit，历史即归档；`docs/` 被覆盖重建，旧日期页不会被删除。

## 已知限制

- 无 API Key 时不做翻译和语义挑选，英文标题会保持英文，重要性只能靠关键词和时效排序。
- 某些 RSS 源在 GitHub 的机房网络下可能不可达，构建日志会列出失败的源，其余源照常出结果。
- GitHub 对公开仓库的 Actions 免费；私有仓库的 Pages 需要相应套餐。
- 页面是静态快照，每次刷新看到的是最近一次构建的结果；手动触发一次 workflow 即可立即更新。
