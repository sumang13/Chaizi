# 拆字查询（Chaizi）

一个离线的汉字拆解查询小工具：输入一个字，按 CJKVI IDS 数据递归展开，一直拆到 IDS 无法再拆为止；同时并列显示该字的**小鹤音形**编码与拆法。

![screenshot](docs/screenshot.png)

## 功能

- 单字查询：IDS 树形拆解，标注「止 / 无记录 / 占位 / 限深」
- 点部件下钻、返回、展开/折叠
- 复制树、复制叶子序列、复制 JSON
- 小鹤音形：全码 / 二分 / 三分 / 拼音（点击复制），附 flypy.cc 原站链接
- 键位图：小弹窗查看鹤形字根图，点图片外侧或 Esc 关闭
- 批量：粘贴文本逐字拆解，导出 TSV
- 最近记录、深链 ?c=豪、拖字入窗、单实例、窗口尺寸记忆

## 运行

- Windows 10 / 11（64 位）
- WebView2 运行时（Windows 10/11 一般已自带；缺失时会降级用 Edge 打开页面）

解压发布包后双击 Chaizi.exe，请保持目录完整（不要只拷 exe）。

运行时数据（WebView2 缓存、最近记录、窗口尺寸）默认写在**程序目录**下的 `userdata/` 与 `window.txt`，整个文件夹可直接搬移；若程序目录不可写，会自动回退到 `%LOCALAPPDATA%\Chaizi`。

## 构建

需要：Windows、.NET Framework 4.8（系统自带 csc.exe）、Node.js 20+。

```powershell
./build.ps1            # 拉取数据、下载 WebView2 SDK、编译并组装到 dist/
./build.ps1 -SkipData  # 复用已缓存的数据
./build.ps1 -NoIx      # 不打包小鹤音形数据（见下方许可说明）
```

产物在 dist/，整目录压缩即可分发。仓库已内置 vendor/ixdata.json，构建时无需联网获取音形数据（IDS 数据仍在构建时下载）。

## 发版说明

Release 描述有两种写法：

1. **自动**：不带说明文件时，由 GitHub 根据提交自动生成。
2. **自定义**：在 `docs/release-notes/` 下新建 `<tag>.md`（例如 `v1.0.2.md`），打 tag 时会把该文件内容作为 Release 描述；模板见 `docs/release-notes/TEMPLATE.md`。

已经发出去的 Release 也可以直接在网页上点 **Edit** 修改描述，不影响已上传的附件。

## 自动发布

仓库已带 .github/workflows/build.yml：

- 推送到 main：构建并上传 artifact
- 推送 v* 标签：构建并自动创建 Release，附上 Chaizi-vX.Y.Z-win-x64.zip

```bash
git tag v1.0.0
git push origin v1.0.0
```

## 数据来源与许可

| 数据 | 来源 | 许可 |
| --- | --- | --- |
| 字形拆解 | cjkvi-ids（基于 CHISE IDS Database） | GPLv2 |
| 小鹤音形码 | flypy.cc 的 ixdata.json，已收录于 vendor/ | 版权归原作者，见 THIRD_PARTY.md |

请注意：

1. 本项目以 GPL-2.0 发布（见 LICENSE），因为分发的二进制中包含 GPLv2 的 IDS 数据。
2. 第三方数据的版权归各自作者，详见 THIRD_PARTY.md；若要再分发音形数据，建议先联系小鹤音形作者取得授权。
3. 构建时可用 ./build.ps1 -NoIx 生成不含音形数据的版本（页面显示“未收录”）。

## 免责声明

拆解结果由 IDS 数据自动展开，可能存在数据本身的歧义或缺失；音形码仅作参考，请以官方输入法为准。
