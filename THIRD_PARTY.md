# 第三方数据说明

本项目包含以下第三方数据，其版权归各自作者所有。

## 1. CJKVI IDS

- 来源：https://github.com/cjkvi/cjkvi-ids （基于 CHISE IDS Database）
- 许可：GPLv2
- 用途：字形拆解（`web/data/ids.js` 由构建时下载的 `ids.txt` 生成）

## 2. 小鹤音形查询数据

- 来源：https://www.flypy.cc/ix/ixdata.json
- 版权：小鹤音形（flypy.cc）作者
- 许可：站点未附明确开源许可；本仓库收录该文件用于格式互操作与离线查询，
  并不改变其版权归属。若需再分发或商用，请先联系原作者取得授权。
- 生成物：`web/data/ix.js`（由 `vendor/ixdata.json` 转换而来）

## 3. 键位图

- `web/assets/xiaohe.png` 为小鹤音形字根图，版权归原作者；仅作说明用途。

## 4. 拼音数据

- 来源：https://github.com/mozillazg/pinyin-data （MIT），取其中的 `kTGHZ2013`、`kXHC1983`、`kHanyuPinyin` 三个字段
- 选取规则：`kTGHZ2013 ∪ kXHC1983` 优先；只有这两表都没有的字才用 `kHanyuPinyin`；再没有的字用同包的 `pinyin.txt`（旧口径兜底，避免丢字）
- 补充来源：汉典 MDict 的「拼音」字段，与上述结果取并集（同一多音字补齐两边的读音，如 `朅` → `qiè hé`）；汉典的单字母残缺补音丢弃
- 许可：MIT
- 用途：`vendor/py.tsv` → `web/data/py.js`，覆盖 45,719 字

## 5. 笔顺数据

- 主要来源：汉典 MDict 词典（2012-09-20 版，`汉典.mdx`），由 `tools/extract-hanzi.py` 抽出单字的「笔顺编号」与「总笔画」
- 校正来源：https://github.com/CNMan/UnicodeCJK-WuBi （GB 13000.1 笔顺规范），8105 规范字优先取该表；npm 包 `chinese-character-strokes`（ISC）
- 处理规则：汉典笔顺仅在「编号位数 == 总笔画」时采信；未收录的字按 IDS 部件编号合成，并在界面标注「推定」
- 说明：派生数据以事实性编号为主，原始 MDict 文件不随仓库分发（见 `.gitignore`）

## 6. 规范字对照表

- 来源：国务院《通用规范汉字表》（2013）附件1《规范字与繁体字、异体字对照表》
- 用途：`vendor/norm.tsv` → `web/data/norm.js`（3,120 规范字 / 2,546 组繁体 / 792 组异体）
- 说明：官方文件通常不受著作权保护；转录差异以官方 PDF 为准

## 7. 在线对照（zdic.net）

- 程序可选访问 https://www.zdic.net/hans/<字>，只抓取「拼音」与「笔顺」编号，在本机界面与本地数据对照显示
- 抓取结果不写入发布包、不落盘（仅本次运行内存），版权归汉典（zdic.net）所有
- 断网、被站点拒绝或页面结构变化时该功能静默降级，不影响本地查询
