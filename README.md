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
| `npm run import:questions -- --clear-progress` | 导入题库并清空练习/错题记录 |
| `npm run build:kb` | 重建 PPT 知识库 |
| `npm run test:api` | 后端核心功能测试 |
| `npm run build` | 生产构建 |

## DeepSeek 说明

- Key 仅存在于后端环境变量，不会下发到前端
- 错题解析与答疑都会先检索老师 PPT，再把相关片段发给模型
- 引用区分 **PDF 真实页码** 与（若可识别的）课件幻灯片编号
- PPT 无依据时会明确提示；通用知识标记为「补充知识」

## 数据持久化（学习记录不会丢）

SQLite 数据库默认路径：`backend/data/sheep_study.db`（已在 `.gitignore`，每人本地一份）。

包含：题目、练习会话、答题记录、错题本、AI 解析、聊天记录、PPT 页面索引。

保证：

- **重新打开 / 重启服务**：只要不删 `sheep_study.db`，练习进度、错题本、AI 对话都会保留
- **再次启动自动导入**：仅当数据库里还没有题目时才会导入；已有题库时不会清空学习记录
- **手动重导题库**：`npm run import:questions` 默认**保留**做题记录；若确实要清空，再加 `--clear-progress`

发给朋友使用时：每人各自克隆运行，学习记录互不影响、保存在各自电脑上。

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

## 安全提示

- 不要将 `.env` 或含 API Key 的文本提交到 Git
- 若 Key 曾出现在明文文件中，建议在 DeepSeek 控制台轮换密钥
