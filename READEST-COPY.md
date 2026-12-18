# Readest Copy · 章节复制助手

基于 Readest（AGPL-3.0），保持原阅读器的书架与本地 TXT / EPUB 导入能力。新增的拆书功能在本地运行，不调用 AI API。

## 下载与安装

进入本仓库 Actions → **Readest Copy desktop packages**，选中成功的运行记录，下载 Artifacts 中对应的 ZIP，然后解压安装：

- Readest-Copy-Windows-x64：Windows 10/11 64 位 NSIS 安装程序。
- Readest-Copy-macOS-universal：同时支持 Apple Silicon 和 Intel 的 DMG。

测试包不含开发者正式签名或公证，可能被系统提示。请核对下载来源是本仓库的构建产物；企业电脑如限制安装，请向管理员申请许可。测试版不会从 Readest 上游自动更新，更新请下载本仓库的新包。通过独立的应用标识隔离默认书库和配置；保留 Readest 的内部子目录结构。若手动选择自定义书库目录，请与原版 Readest 使用不同路径。

## 使用方式

1. 在书架导入本地 TXT 或 EPUB，打开书籍。
2. 点击阅读器工具栏的 **AI 拆书** 按钮。
3. 单章：点击目录行右侧的复制按钮。批量：输入 1-10、1,3,5-10，或直接勾选。
4. 勾选“添加提示词”，从提示词库选择；关闭则直接复制正文。
5. 点击“复制并进入下一批”，下一批会从本次选择的最后一个章节之后开始。到达末尾后不会自动重复末章。
6. 粘贴到你的 AI 工具。软件不自动提交正文。

目录按书中 TOC 与 Spine 的阅读顺序建立。章节文字按需提取，预览过长时会截断显示，但剪贴板仍为完整选择。没有有效 TOC 的书可按正文文件分节或使用自定义章节正则；遇到损坏锚点会报错而非静默复制错误文本。

## 开发测试

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm --filter @readest/readest-app setup-vendors
cd apps/readest-app
pnpm exec dotenv -e .env -e .env.test.local -- vitest run src/__tests__/ai-dissect
pnpm tauri dev
```

上游项目和许可证见 README.md、LICENSE。构建使用上游的 Tauri 工具链，不要求上游发布密钥。
