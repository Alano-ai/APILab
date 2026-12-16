# APILab

**把同一条提示词发给两个模型，检查返回结构、首字延迟和用量。** 支持 OpenAI Responses、Chat Completions 兼容接口、Claude Messages 和 Gemini。打开页面即可运行本地示例，无需注册或提供密钥。

[打开调试台](https://alano-ai.github.io/APILab/) · [单文件版](https://alano-ai.github.io/APILab/APILab.html) · [本机服务](#本机服务)

**无需密钥，点击即运行**　[比较两个 200 响应的 JSON 结构](https://alano-ai.github.io/APILab/#compare) · [模拟一侧返回 429](https://alano-ai.github.io/APILab/#rate-limit)

两个链接都使用内置数据。也可以在「加载示例」或「快速上手」里打开新标签页，原来的输入会保留。链接仅选择固定示例，无法设置端点、传入密钥或发起真实模型请求。

![两侧都返回 HTTP 200，但 B 把日期从字符串变成了对象，输出校验标出类型差异](docs/comparison.png)

## 手动复现 JSON 类型差异

1. 保持默认的「提取结构化数据」示例，开启「双模型对比」。默认使用 Mock Fast 和 Mock Pro。
2. 展开「输出校验」，点「填入提取示例」，运行对比。
3. 两侧都返回 HTTP 200。A 返回字符串日期，B 返回包含月份与日期的对象。校验会指出 B 的 `$.date` 类型不符。
4. 查看请求体和原始响应，或通过「查看代码」获取 Bash cURL。下载图标打开本轮诊断报告，可以复制或保存 JSON。

本地示例用定时分片模拟流式响应，不进行推理。三个内置示例返回固定内容，其他输入会回显。模拟额度、耗时和 Token 不能用于评价真实模型。选择「模拟限流 · 429」可测试错误显示。

## 连接选择

| 方式 | 适用场景 | 数据去向 |
| --- | --- | --- |
| 本地模拟 | 试用、演示、离线交互 | 消息留在当前页面 |
| 浏览器直连 | 自己控制且支持 CORS 的服务、临时凭据 | 浏览器直接请求所填地址 |
| 本机服务 | 长期密钥、需要服务端发请求的供应商 | 浏览器访问本机服务，由本机进程调用一个预先配置的上游 |

使用真实服务前先核对域名、模型 ID 和计费规则。双模型对比会并行发送两侧请求，使用真实服务可能产生两笔费用。浏览器直连需要对应服务允许该网页来源。长期密钥建议只配置在自己的本机服务进程中。

### 本机服务

需要支持直接执行 TypeScript 的 Node.js，推荐 Node 24 LTS，最低 22.18。克隆仓库后运行以下命令。

```sh
npm ci
npm run build
npm start
```

打开 <http://127.0.0.1:4317>，在「连接方式」中选「本机服务」。默认对接本机的 `http://127.0.0.1:11434/v1`，需要自行启动模型服务并填写实际模型 ID。默认不会启动或下载模型。

要更换上游，复制 [.env.example](.env.example) 为 `.env.local`，按下表设置后重启。密钥填入 `LAB_KEY`，模型名填入 `LAB_MODEL`。该文件已加入 Git 忽略规则。不要使用 `VITE_` 前缀存秘密，也不要把密钥放进地址、消息或扩展参数。

| LAB_PROTOCOL | LAB_BASE 示例 | 自动拼接的路径 |
| --- | --- | --- |
| responses | https://api.openai.com/v1 | /responses |
| chat | https://api.openai.com/v1 | /chat/completions |
| claude | https://api.anthropic.com/v1 | /messages |
| gemini | https://generativelanguage.googleapis.com/v1beta | /models/{模型名}:generateContent 或 streamGenerateContent |

本机服务只监听 IPv4 回环地址，限制 Host、来源、协议路由及请求大小，拒绝跟随重定向。适合单人本机使用。不要把它暴露到公网或配置端口转发。普通网页和离线 HTML 不包含这个服务，无法读取你的本机环境变量。

### 如何读数和复现

- 首字延迟从点击运行后的请求处理开始，计算到首段可见文本。非流式返回时通常接近总耗时。节奏图按时间分段统计文本片段数，每段不等于一个 Token。
- 真实用量取服务返回的 usage 数据，缺失显示为 —。不同服务对推理与缓存的口径有差异。总量可能与可见输入、输出之和不同。
- Claude 的输入量包含未缓存输入、缓存读取和缓存写入。同一轮流式返回的累计值只计一次。诊断报告会分列三项，便于按供应商的[缓存计量规则](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)核对。
- 「输出校验」在本地解析完整文本并递归检查 JSON 样例的字段和类型，允许额外字段。数组按样例首项检查，空样例数组只要求数组类型。最多显示八处差异。它不校验具体值，也不实现完整 JSON Schema。
- 「带入上下文继续提问」会把当前问答加入下一轮输入。普通运行是独立请求。运行记录只保留当前页面最近 20 次手动运行，刷新后清空。
- 温度不兼容时，点「使用服务默认值」省略该参数。扩展参数按顶层字段合并，两侧共用。Gemini 还会合并 `generationConfig` 内部字段。例如添加 `{"generationConfig":{"topP":0.95}}` 会保留面板设置的温度和输出上限。若显式填写的值与面板冲突，发送前会提示修改。
- 部分兼容服务不支持流式用量参数，可换用普通 JSON 响应。协议或版本路径填错常导致 400 或 404。
- 支持文本、Markdown 和 JSON。暂不执行工具调用，不处理音视频。流式视图显示解析后的事件数据，原始记录保留约 20 万字符。超时或断流会保留部分输出。

### 隐私与迁移

新版不将密钥、消息或历史写入 localStorage，也不读写旧版数据。旧版已经保存过的密钥可能仍在原站点的浏览器存储中，请按需备份并自行处理。浏览器直连模式在更换地址或协议时清空密钥。模型输出中的远程图片不会自动加载。

诊断报告使用字段白名单，只保留模型标识、协议、时间、状态、用量、校验结果和片段时序等信息。请求体、原始响应与 cURL 仍可能包含你输入的私人内容，复制分享前请检查。

## 开发与验证

```sh
npm run dev
npm run lint
npm test
npm run build
npm run preview
```

`lint` 运行 TypeScript 静态检查。测试使用 Node 内置测试器与临时回环服务，不需要供应商密钥。构建生成可部署的 `dist/index.html`、相对路径资源和可直接打开的 `dist/APILab.html`。如需离线使用，可将单文件版另存为 HTML 或复制本地构建文件。

GitHub Pages 从 `gh-pages` 分支根目录发布。更新时先在主分支验证构建，再仅同步 `dist` 里的文件及空的 `.nojekyll`。源码、环境文件和本机服务不进入发布目录。

发布完成后，在**保留本次发布产物的目录**运行 `npm run check:pages`。命令按本地构建产物核对线上首页、离线单文件、脚本和样式的响应状态、媒体类型及 SHA-256。任一不符会返回非零退出码。这样可以发现首页返回 200 却仍在加载旧源码的情况。验证其他站点可执行 `npm run check:pages -- https://example.org/APILab/`。

协议参考：[OpenAI Responses](https://developers.openai.com/api/docs/guides/streaming-responses) · [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) · [Claude Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) · [Gemini](https://ai.google.dev/api/generate-content)

## 许可证

MIT License
