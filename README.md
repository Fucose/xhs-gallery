# 红书画廊 · 原图下载

一个小红书（RedNote）油猴脚本：**画廊模式浏览笔记图片 + 一键下载高清原图**。

## 功能

- 🖼️ **画廊浏览**：全屏网格查看整篇笔记图片，点击放大（lightbox），键盘 ← → 翻图、ESC 关闭
- ⬇️ **原图下载**：WebP 无损 / JPEG 兼容两种格式，可勾选下载或全量下载
- 📦 **打包 ZIP**：单篇笔记所有图打包成一个 zip
- 🏷️ **规范命名**：`昵称_作者ID_作品ID_序号.webp`
- 💾 **状态记忆**：下载过的笔记自动标记
- 🎛️ **可配置**：下载方式、格式、间隔、画廊尺寸、进入详情页自动展开画廊

## 安装

1. 安装 [Tampermonkey](https://www.tampermonkey.net/) 浏览器扩展
2. 点击 [安装脚本](https://raw.githubusercontent.com/Fucose/xhs-gallery/main/xhs-image-downloader.user.js)，Tampermonkey 会自动弹出安装框
3. 打开 [小红书](https://www.xiaohongshu.com/)，页面右下角会出现工具栏

> 已安装的用户会通过 `@updateURL` 自动接收更新。

## 使用

- **笔记详情页**：工具栏提供「画廊浏览」「下载全部图片」
- **首页 / 个人主页**：工具栏提供「自动展示画廊」开关（开启时右上角显示 `AUTO`）与「设置」
- 点击 ⋯ 进入设置面板，所有选项即时保存

## 兼容性

- 浏览器：Chrome / Edge / Firefox（需支持 Tampermonkey）
- 站点：xiaohongshu.com、rednote.com

## 许可证

[MIT](./LICENSE)
