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
