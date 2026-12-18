# Sheep Study Studio · 材料科学研究方法 AI 智能学习系统

面向大学本科《材料科学研究方法》期末复习的本地智能学习软件：真实题库刷题、自动判分、错题本、学习分析，以及基于老师课程 PPT 的 DeepSeek RAG 答疑。

## 功能概览

- **章节练习**：按老师 13 章目录刷题（第十三章无客观题时显示 0 题）
- **随机抽题**：可配置数量/章节/题型/错题/未掌握范围，选项可打乱且答案映射正确
- **自动判分**：选择题 / 判断题 / 填空题；`Q162`、`Q163` 等 `auto_grade=false` 题目不自动判分
- **错题本**：自动收录、错误次数累计、掌握状态、AI 解析
- **PPT 知识库**：856 页课程 PPT 本地检索（FTS + 关键词）
- **DeepSeek AI**：错题解析与答疑；API 失败不影响基础刷题
- **学习分析**：章节/题型统计、薄弱点、历史趋势；未测试章节不记 0 分

## 目录结构

```
sheep_study_studio/
├── data/
│   ├── questions.json                 # 题库（由源 JSON 复制）
│   └── 材料科学研究方法合集.pdf        # 老师完整 PPT
├── backend/                           # Express + TypeScript + node:sqlite
├── frontend/                          # React + Vite + Ant Design
├── reports/                           # 校验/导入/测试报告
├── .env.example
└── README.md
```

## 环境要求

- Node.js **22+**（推荐 22/24，使用内置 `node:sqlite`）
- DeepSeek API Key（可选；无 Key 仍可刷题）

## 快速启动

### 1. 准备源文件

将以下文件放到 `data/`（仓库若已包含可跳过）：

- `questions.json`（或把 `材料科学研究方法_题库.json` 复制为该文件）
- `材料科学研究方法合集.pdf`

人工核对版 Word（`材料科学研究方法_题库.docx`）仅作校对依据，运行时不解析。

### 2. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`：

```env
DEEPSEEK_API_KEY=sk-your-key-here
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
```

### 3. 安装依赖

```bash
npm run install:all
```

### 4. 导入题库（可选，服务启动时若库为空会自动导入）

```bash
npm run validate:questions
npm run import:questions
```

### 5. 构建 PPT 知识库（可选，首次启动也会后台构建）

```bash
npm run build:kb
```

856 页解析可能需要数分钟，只需构建一次。

### 6. 启动

```bash
npm run dev
```

- 前端：http://127.0.0.1:5173
- 后端 API：http://127.0.0.1:8787

## 常用命令

| 命令 | 说明 |
|---|---|
| `npm run dev` | 同时启动前后端 |
| `npm run validate:questions` | 题库校验 |
| `npm run import:questions` | 导入题库到 SQLite（默认保留做题记录） |
| `ALLOW_CLEAR_PROGRESS=1 npm run import:questions -- --clear-progress` | 导入题库并清空练习/错题（需双确认） |
| `npm run build:kb` | 重建 PPT 知识库 |
| `npm run test:api` | 后端核心功能测试 |
| `npm run build` | 生产构建 |

## DeepSeek 说明

- Key 仅存在于后端环境变量，不会下发到前端
- 错题解析与答疑都会先检索老师 PPT，再把相关片段发给模型
- 引用区分 **PDF 真实页码** 与（若可识别的）课件幻灯片编号
- PPT 无依据时会明确提示；通用知识标记为「补充知识」

## 账号与数据隔离

固定两个账号，密码不写在仓库里，通过环境变量配置：

| 账号 | 用途 | 密码变量 |
|---|---|---|
| `sheep` | 正式使用 | `SHEEP_PASSWORD` |
| `lion` | 测试 | `LION_PASSWORD` |

本地写在 `.env`；云端用 `fly secrets set SHEEP_PASSWORD=... LION_PASSWORD=...`。未设置的账号无法登录。

两边的做题、错题本、答疑记录完全分开。可在 lion 上随便测、随便升级验证；**不会动到 sheep 的记录**。

## 数据持久化（学习记录不会丢）

- 本地：`backend/data/sheep_study.db`
- 云端（Fly）：`/data/sheep_study.db`（挂在 `sheep_data` 持久卷上）

保证：

- **redeploy / 重启 / 发版**：只更新代码镜像，**不会**重置 SQLite；sheep 与 lion 进度都保留
- **schema 升级**：只做保留式迁移（旧数据归入对应用户），禁止 `DROP` 清进度
- **自动导入题库**：仅当库里还没有题目时导入，且不会清空学习记录
- **手动清空**：必须同时满足 `--clear-progress` 与环境变量 `ALLOW_CLEAR_PROGRESS=1`，否则拒绝执行

用 lion 做测试、用 sheep 正式刷题，是安全的；不要删除 Fly 卷或本地 `sheep_study.db` 文件。

## 验收相关报告

- `reports/question_import_validation.json`
- `reports/question_import_report.json`
- `reports/test_report.md`

## 已知限制

1. PPT 中图片型幻灯片文本提取可能为空；当前未强制 OCR（不影响刷题；检索质量可能下降）。
2. 填空题采用规范化匹配 + 不确定时「待核对」，不能覆盖所有同义写法。
3. `node:sqlite` 在 Node 中仍为实验特性，需 Node 22+。
4. 题库中存在少量题干高度相似的题目（校验报告 warning），按源数据保留，未擅自删改。
5. 第九、十一、十二、十三章在 PDF 中覆盖不完整或无客观题，属源数据事实，系统如实展示。

## 手机随时访问（云端部署）

本地电脑关机后手机就打不开。要「随时用」，需要部署到云端（推荐 [Fly.io](https://fly.io)，带持久磁盘保存学习记录）。

已提供：

- `Dockerfile`：单容器跑前端 + API + SQLite
- `fly.toml`：Fly.io 配置（`/data` 卷持久化数据库）

简要步骤：

```bash
# 1. 安装 flyctl 并登录
# 2. 在项目根目录
fly apps create sheep-study-studio   # 若名字被占用可改名，并同步改 fly.toml
fly volumes create sheep_data --region nrt --size 3
fly secrets set DEEPSEEK_API_KEY=sk-your-key
fly deploy
```

部署成功后会得到类似 `https://sheep-study-studio.fly.dev` 的地址，手机浏览器打开即可；学习记录写在云端磁盘，重开不会丢。

## 安全提示

- 不要将 `.env` 或含 API Key 的文本提交到 Git
- 若 Key 曾出现在明文文件中，建议在 DeepSeek 控制台轮换密钥
