# 拆字查询（Chaizi）

一个离线的汉字拆解查询小工具：输入一个字，按 CJKVI IDS 数据递归展开，一直拆到 IDS 无法再拆为止；同时并列显示该字的**小鹤音形**编码与拆法。

![screenshot](docs/screenshot.png)

## 功能

- 单字查询：IDS 树形拆解，标注「止 / 无记录 / 占位 / 限深」
- 标题区并列显示：**拼音**（多音字全部列出）、**笔顺编号**（未收录时按部件推定，如 `扌121 + 哈251341251`）、**字表**（一级/二级/三级字或表外字）与**相关字**（繁体/简体/异体，各带身份标注）
- 汉典在线对照：右侧「汉典在线」取 zdic.net 的拼音（多音字取全部读音）与笔顺编号，与本地值并排显示；「开启/关闭」控制是否每次查询自动拉取，关闭后点「刷新」才拉取（需联网、仅桌面程序；失败不影响本地功能）
- 汉语国学在线对照：右侧「汉语国学」取 hanyuguoxue.com 的拼音、笔顺名称、笔顺编码，拼音/笔顺码与本地值对照；同样支持「开启/关闭」自动获取（需联网、仅桌面程序）
- 点部件下钻、返回、前进/后退、展开/折叠
- 复制树、复制叶子序列、复制 JSON
- 小鹤音形：全码 / 二分 / 三分（点击复制），标题右侧可跳到 flypy.cc 原站对照
- 自定义音形：点「选择…」指定自己的 `字<TAB>编码` 词库（如 单词字.yaml），每次查询实时读取、只读不写
- 键位图：小弹窗查看鹤形字根图，点图片外侧或 Esc 关闭
- 批量：粘贴文本逐字拆解，导出 TSV
- 最近记录：底部单行显示（超出隐藏）、深链 ?c=豪、拖字入窗、单实例、窗口尺寸记忆

## 运行

- Windows 10 / 11（64 位）
- WebView2 运行时（Windows 10/11 一般已自带；缺失时会降级用 Edge 打开页面）

解压发布包后双击 Chaizi.exe，请保持目录完整（不要只拷 exe）。

运行时数据（WebView2 缓存、最近记录、窗口尺寸）默认写在**程序目录**下的 `userdata/` 与 `window.txt`，整个文件夹可直接搬移；若程序目录不可写，会自动回退到 `%LOCALAPPDATA%\Chaizi`。

## 自定义音形

「自定义音形」读取你自己的编码表（Rime 风格的 `字<TAB>编码`，每行一条，同一个字可有多条）：

- 右侧「自定义音形」点「选择…」选文件，路径写入程序目录的 `custom.txt`（一行）；也可手动编辑它；
- **每次查询都会重新读取文件**，改完不用重启；程序只读该文件，不会修改、也不会锁住它；
- 选择文件时严格校验：必须是 UTF-8，且每一行都是「一个字符 + 制表符 + 非空编码」。

## 构建

需要：Windows、.NET Framework 4.8（系统自带 csc.exe）、Node.js 20+。

```powershell
./build.ps1            # 拉取数据、下载 WebView2 SDK、编译并组装到 dist/
./build.ps1 -SkipData  # 复用已缓存的数据
./build.ps1 -NoIx      # 不打包小鹤音形数据（见下方许可说明）
./build.ps1 -NoEnrich  # 不打包拼音/笔顺/规范字表
```

产物在 dist/，整目录压缩即可分发。仓库已内置 vendor/ixdata.json，构建时无需联网获取音形数据（IDS 数据仍在构建时下载）。

拼音、笔顺、规范字表来自仓库内的 `vendor/*.tsv`（由 `tools/extract-hanzi.py` 从汉典 MDict、CNMan、pinyin-data 的 kTGHZ2013/kXHC1983/kHanyuPinyin、通用规范汉字表合并而来），`tools/make-enrich.mjs` 负责校验并生成 `web/data/{bs,py,norm}.js`；缺失时会自动跳过对应展示项。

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
| 拼音 | mozillazg/pinyin-data（源：Unihan / 汉典） | MIT |
| 笔顺编号 | 汉典 MDict（2012 版）+ CNMan/UnicodeCJK-WuBi 校正 | 见 THIRD_PARTY.md |
| 规范字/繁体/异体 | 国务院《通用规范汉字表》（2013）附件1 | 官方文件 |

请注意：

1. 本项目以 GPL-2.0 发布（见 LICENSE），因为分发的二进制中包含 GPLv2 的 IDS 数据。
2. 第三方数据的版权归各自作者，详见 THIRD_PARTY.md；若要再分发音形数据，建议先联系小鹤音形作者取得授权。
3. 构建时可用 ./build.ps1 -NoIx 生成不含音形数据的版本（页面显示“未收录”）。
4. 笔顺、拼音、规范字表可分别用 -NoEnrich 去掉；拼音来自 MIT 许可的 pinyin-data，可直接分发。
5. 笔顺数据由汉典 MDict 派生，仅作形近参考；规范字对照以《通用规范汉字表》原文为准。

## 免责声明

拆解结果由 IDS 数据自动展开，可能存在数据本身的歧义或缺失；音形码仅作参考，请以官方输入法为准。笔顺的“推定”值由部件编号拼接，包围结构不做推断，可能与规范笔顺不同。
