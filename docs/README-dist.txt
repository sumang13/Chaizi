拆字查询 (Chaizi) v2.2.0
========================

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
3. 点击树里的任意部件，即以它为根继续下钻；左上角 ← / → 前进后退
4. 标题区显示拼音、笔顺编号（未收录时按部件推定）、字表身份（一级/二级/三级字或表外字）
   与相关字（繁体/简体/异体，每个字后附其身份）；表外字指不在《通用规范汉字表》8105 字内
5. 右侧「小鹤音形」显示全码 / 二分 / 三分，点击编码可复制；标题右侧「在 flypy.cc 中查看」可跳原站
6. 点顶部「设置」可指定：自定义音形词库（每行「字 + Tab + 编码」）、二分表（每行
   「字 + Tab + 部件1 部件2」）、批量导出目录；每次查询实时读取，只读、不修改这些文件
7. 顶部「键位图」整幅弹出字根图（上沿对齐查询框上沿、下沿齐最近记录），
   点图外空白、右上角 × 或按 Esc 关闭
8. 「批量」可粘贴文本逐字拆解，导出 TSV 到设置里的目录（未设置时首次导出会询问）
9. 快捷键：Ctrl+K 聚焦，Esc 清空，Alt+← / Alt+→ 前进后退
10. 右侧「汉典在线」会取 zdic.net 的拼音（多音字取全部）与笔顺编号做对照（需联网；
    「开启/关闭」控制是否每次查询自动拉取，关闭后点「刷新」才拉取；失败或站点改版时只显示提示，
    不影响本地查询）
11. 右侧「汉语国学」会取 hanyuguoxue.com 的拼音、笔顺名称、笔顺编码（需联网；同样支持
    「开启/关闭」，关闭后点「刷新」拉取；取页统一走内嵌浏览器（真实浏览器内核，
    自动处理安全验证并拦掉广告请求）；失败只显示提示）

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
web\data\bs.js                   笔顺编号（57,943 字）
web\data\py.js                   拼音（45,719 字）
web\data\norm.js                 规范字/繁体/异体对照表
web\assets\xiaohe.png            鹤形字根图
userdata\custom.txt              自定义音形词库路径（一行；可选，点「设置」自动生成）
userdata\settings.txt            二分表路径与批量导出目录（键值行；可选，点「设置」自动生成）
userdata\online-cache.tsv        在线对照缓存（zdic/汉语国学，永久保存；可删）
userdata\window.txt              窗口位置与尺寸
userdata\EBWebView\              WebView2 缓存（最近记录、两个在线开关的状态等）
log.txt                          启动异常或跨屏 DPI 迁移时生成，可删

缓存位置
--------
userdata\        本程序目录下（WebView2 缓存、最近记录、窗口尺寸、在线缓存、词库路径）
整个文件夹可直接拷走；更新程序时保留 userdata 即可；删除它则重置，不影响程序本身。
若程序目录不可写，会自动改用 %LOCALAPPDATA%\Chaizi。

数据来源
--------
- 拆解：CJKVI IDS（基于 CHISE IDS Database），GPLv2
- 音形：flypy.cc 的 ixdata.json，版权归小鹤音形作者
- 拼音：pinyin-data（kTGHZ2013/kXHC1983/kHanyuPinyin，MIT）与汉典读音，以 TGHZ/XHC/汉典为底；笔顺：汉典 MDict + CNMan（GB 13000.1）
- 字表：国务院《通用规范汉字表》（2013）附件1
- 详见仓库 THIRD_PARTY.md

许可
----
本项目以 GPL-2.0 发布。

项目主页
--------
https://github.com/sumang13/Chaizi
