# BioBench

BioBench 是一个基于 Electron + TypeScript 从零编写的桌面端生物序列比对编辑与分析工具（零运行时第三方依赖）。

它的功能设计参考了经典的 **BioEdit** 序列比对编辑器。由于 BioEdit 项目已于 2021/5/10 停止更新，BioBench 致力于以现代桌面界面与跨平台架构覆盖 BioEdit 的常用分析与编辑功能。BioBench 为完全独立实现的开源程序，不包含 BioEdit 的任何代码、图标或文档，与 BioEdit 及其作者无任何关联。

## 下载与运行

### 直接使用（Windows 便携版）

前往 [Releases](https://github.com/ranjtagarwal143-crypto/biobench/releases) 页面下载 `BioBench-<版本>-portable.exe`，双击即可直接运行，无需安装。

### 从源码运行

需要 **Node.js 22** 或更高版本：

```bash
git clone https://github.com/ranjtagarwal143-crypto/biobench.git
cd biobench
npm install
npm start
```

## 核心功能

| 类别 | 功能 |
| --- | --- |
| 文件与格式 | 读写 FASTA、GenBank（含特征）、EMBL、NBRF/PIR、PHYLIP（交错 / 顺序）、Clustal、GCG MSF、MEGA、NEXUS、Stockholm、GCG、纯文本；读取 ABI / SCF 色谱图；支持拖放打开、最近文件列表、从剪贴板新建 |
| 比对编辑器 | Canvas 画布渲染，支持大比对流畅滚动；选择 / 编辑（插入、改写）/ 滑动三种模式；区块、整行、整列选择；插入/删除空位；撤销重做；序列锁定；查找；多种配色方案（核苷酸、ClustalX、Zappo、Taylor、疏水性）；一致性 / 相似性阴影；参考序列点号显示；一致序列行 |
| 序列变换与分析 | 反向互补 / 反向 / 互补（默认在新窗口打开并提示保存，保留原位替换选项）、DNA↔RNA、大小写、去空位；六框翻译、格式化翻译报告、反向翻译；组成统计与分子量、pI、消光系数；密码子使用偏好（RSCU、GC3、ENC）；ORF 查找；IUPAC / PROSITE / 正则基序搜索；点图；双序列比对（全局、局部、末端免罚） |
| 酶切与引物 | 内置约 150 种商品化限制酶（REBASE）；酶切图谱、虚拟酶切片段、质粒图谱；寡核苷酸 Tm（最近邻法）、分子量、发夹与二聚体分析 |
| 多序列比对分析 | ClustalW 风格渐进式多序列比对、谱比对、一致序列、一致性矩阵、香农熵、互信息、位点汇总、保守区识别、密码子对齐（翻译视图切换）；耗时计算运行在 Web Worker 中避免阻塞界面 |
| 系统发育 | p、JC69、K2P、F81、Tamura、TN93、LogDet、Poisson、Kimura 蛋白距离；NJ、UPGMA 建树；Bootstrap 与多数规则一致树；树查看器（矩形、斜线、环形、无根）；中点 / 外群定根；Newick 导入导出 |
| RNA 结构 | 二级结构预测（最小自由能简化模型、Nussinov）；环形图与弧形图；共变分析 |
| 在线与本地检索 | NCBI BLAST 在线搜索、Entrez 序列下载、调用本地 BLAST+ |
| 导出与主题 | 导出 SVG / PNG / 文本 / CSV、打印、导出 PDF；支持浅色 / 深色主题；派生结果窗口关闭时自动提示保存 |

## 开发与构建命令

```bash
npm start         # 构建并启动 Electron 桌面应用
npm run build     # 使用 esbuild 打包 main / preload / renderer / worker 到 dist/
npm run typecheck # 运行 TypeScript 严格类型检查（tsc --noEmit）
npm test          # 使用 node --test 运行 test/core/ 下的单元测试
npm run check     # 依次执行 typecheck、test 与 build
npm run dist      # 打包 Windows 便携版（输出到 release/BioBench-<版本>-portable.exe）
npm run dist:dir  # 打包未压缩的 Windows 应用目录（输出到 release/win-unpacked/）
npm run icon      # 重新生成应用图标（assets/icon.png 与 build/icon.ico）
```

## 目录结构

```text
src/core/         纯 TypeScript 算法库（无 DOM / Node / Electron 依赖，单元测试覆盖）
  seq/            字母表与遗传密码表
  io/             生物序列格式读写与特征解析
  trace/          ABI / SCF 色谱图解析
  align/          打分矩阵、双序列比对、多序列比对、比对编辑与列统计
  analysis/       组成、密码子、ORF、基序、点图、限制酶、引物、蛋白、RNA
  phylo/          距离模型、建树、Bootstrap、Newick 与树布局
  plasmid/        质粒图谱布局
  web/            NCBI BLAST / Entrez / 本地 BLAST+ 封装
src/main/         Electron 主进程（窗口、自定义协议、文件对话框、设置、网络代理）
src/preload/      预加载脚本（window.biobenchHost 桥接）
src/renderer/     界面层：Canvas 编辑器、菜单、对话框、Web Worker 与各类可视化视图
test/core/        核心算法库单元测试（38 项测试）
scripts/          esbuild 构建脚本与图标生成脚本
assets/ & build/  应用图标与打包资源
docs/             架构说明（ARCHITECTURE.md）与开发进度（PROGRESS.md）
```

详细模块设计与接口约定请参阅 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，版本进度请参阅 [docs/PROGRESS.md](docs/PROGRESS.md)。

## 当前进度与后续计划

- **已完成（v0.1.0）**：完整核心算法库、Electron 桌面端界面与全部核心视图、38 项单元测试全部通过、Windows 便携版打包与端到端自检。
- **后续计划**：
  - 原生项目格式（持久化保存视图设置、特征注释、序列锁定等状态）
  - 出版级“图形视图”分页阴影排版
  - 特征注释的图形化编辑
  - 色谱图与比对行的联动编辑
  - 自定义配色表与自定义打分矩阵导入界面
  - 在线 BLAST、Entrez 与本地 BLAST+ 的真实网络环境端到端验证

## 数据来源

- 打分矩阵：NCBI BLAST 矩阵、ClustalW 2.1
- 遗传密码：NCBI Genetic Codes
- 限制酶数据：REBASE
- 最近邻热力学参数：SantaLucia (1998)
