# 拾页英语 · CET-Study

原生微信小程序，面向英语四、六级备考。把练习中的问题和答案记入知识库，再按到期日期复习，用学习记录和模考成绩安排下一轮练习。

## 本机启动

Windows 安装 Python 3.11 或更高版本，双击 [backend/start.cmd](backend/start.cmd)。首次会创建独立环境并安装依赖。看到 Uvicorn 的启动完成提示后，打开 [健康检查](http://127.0.0.1:8000/health) 或 [接口文档](http://127.0.0.1:8000/docs)。保持窗口运行，按 Ctrl+C 停服。也可以在仓库根目录手动启动。

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -r backend/requirements.txt
backend/.venv/Scripts/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

### 配置 DeepSeek（生词补全和学习计划共用）

1. 若没有 `backend/.env`，从 [backend/.env.example](backend/.env.example) 复制一份到同目录，命名为 `.env`。默认地址为 `https://api.deepseek.com`，模型为 `deepseek-flash`。只在本机后端的 `.env` 填写 `AI_API_KEY`，不要提交、截图或打包该文件。更换密钥后重启服务。
2. 使用支持 Chat Completions 的兼容服务。根地址包含服务商要求的版本路径，后端会追加 `/chat/completions`，使用 Bearer 鉴权和非流式文本响应。远端用 HTTPS。重启后 `aiConfigured` 为 true 只表示配置就绪，尚未验证额度、权限或模型输出。
3. 在「收录生词」填词和原句，点补全，核对后采纳，再保存。计划页点「试试 AI 推荐」，比较分配后决定是否采纳。默认刷新不调用模型。未配置时，仍可手填、复习、使用规则和手调。

两项功能向 [DeepSeek 官方接口](https://api-docs.deepseek.com/zh-cn/) 请求[结构化 JSON 输出](https://api-docs.deepseek.com/zh-cn/guides/json_mode/)，关闭思考模式，每次最多输出 768 tokens。服务端继续检查字段、类型和预算。模型建议仍需人工校对。

## 在微信开发者工具运行

1. 导入仓库中的 `frontend/` 目录，使用有权限的 AppID，选择普通编译。
2. 从「今日」进入「知识库」。六级首次使用时有 6 条标注为示例的笔记，四级从空库开始。可在「我的」切换考试。
3. 从「今日 → 开始复习」选生词，回忆后点「核对答案」并自评。回到知识库查看等级和下次日期。新增笔记默认次日第一次复习，详情页可提前加练。
4. 在「我的」填写目标和模考，进入「计划」查看分配并开始专注，结束后到「学情」查看当天的有效时长。

学习记录存本机，清理缓存可能丢失。计划请求发送成绩、目标、错因数量和到期卡元数据。点 AI 推荐后模型仅收到汇总及分项资料，点生词补全后模型收到词条及可选原句。请勿填写敏感信息。演示删除或空库时请用独立测试环境。

小程序服务地址在 [api.js](frontend/utils/api.js)，默认指向本机模拟器可访问的 `http://127.0.0.1:8000`。服务中断可离线计算，恢复后在未开练的计划页点「重试连接」。已采纳的 AI 结果和已开始的计划不会因重试被替换。真机上的回环地址指向手机，本版只为本机演示配置，无用户鉴权，请勿直接暴露到公网。

## 开发与验证

仓库根目录用 Node.js 24 执行回归测试，无需安装第三方包。

```powershell
node --test tests/*.test.js
backend/.venv/Scripts/python -m unittest discover -s tests -p "test_*.py"
node tests/smoke.js
```

前两条为独立测试。第三条需要先启动服务，核对 243 组规则和手调分配。配置模型后可另运行 `node tests/smoke.js --ai`，将额外发出 6 次模型请求，可能计费。请人工检查两种语境下的 account for、无语境常用义和三份不同档案的建议。模拟器实测见[测试报告](docs/06-测试报告.md)。

- `frontend/pages/` 包含四个 Tab 和五个普通页面。
- `frontend/utils/` 管理本机数据、排期、计划请求和统计，`frontend/mock/` 提供首次示例及本地计划计算。
- `tests/` 存放自动回归用例，`docs/design/` 保留交互说明和设计稿。

- `backend/main.py` 处理路由及错误，`planner.py` 校验计划和分配时长，`ai.py` 调用模型并校验返回值。接口示例见[系统设计](docs/02-系统设计.md)。
