拆字查询 (Chaizi) v1
====================

离线的汉字拆解查询工具：输入一个字，按 CJKVI IDS 数据递归展开，一直拆到
IDS 无法再拆为止；右侧同时显示该字的小鹤音形编码与拆法。

运行环境
--------
- Windows 10 / 11（64 位）
- WebView2 运行时（Win10/11 一般已自带；缺失时程序会自动改用 Edge 打开页面）

使用方法
--------
1. 双击 Chaizi.exe（请保持本目录完整，不要只拷 exe）
2. 输入一个汉字，回车
3. 点击树里的任意部件，即以它为根继续下钻；左上角 ← 返回
4. 右侧「小鹤音形」显示全码 / 二分 / 三分 / 拼音，点击编码可复制
5. 顶部「键位图」弹出字根图，点图片外侧或按 Esc 关闭
6. 「批量」可粘贴文本逐字拆解，导出 TSV
7. 快捷键：Ctrl+K 聚焦，Esc 清空，Alt+← 返回

首次运行提示
------------
本程序暂未做代码签名。若出现「Windows 已保护你的电脑」：
  点「更多信息」→「仍要运行」。
若从 zip 解压后被系统标记，可在 PowerShell 中执行：
  Unblock-File .\Chaizi.exe

文件说明
--------
Chaizi.exe                       主程序
WebView2Loader.dll               WebView2 加载器（必须同目录）
Microsoft.Web.WebView2.*.dll     WebView2 托管程序集
web\index.html / app.js / core.js / style.css
web\data\ids.js                  IDS 拆解数据（89,937 字）
web\data\ix.js                   小鹤音形数据（8,407 字）
web\assets\xiaohe.png            鹤形字根图
log.txt                          仅启动异常时生成，可删
userdata\                        仅在无法写用户目录时生成的缓存，可删

缓存位置
--------
userdata\        本程序目录下（WebView2 缓存、最近记录）
window.txt       本程序目录下（窗口位置与尺寸）
整个文件夹可直接拷走；删除 userdata 即重置，不影响程序本身。

数据来源
--------
- 拆解：CJKVI IDS（基于 CHISE IDS Database），GPLv2
- 音形：flypy.cc 的 ixdata.json，版权归小鹤音形作者
- 详见仓库 THIRD_PARTY.md

许可
----
本项目以 GPL-2.0 发布。

项目主页
--------
https://github.com/sumang13/Chaizi
