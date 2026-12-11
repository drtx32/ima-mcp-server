# ima-mcp-server

将 [IMA 知识库](https://ima.qq.com) 官方 OpenAPI 封装为标准 **MCP（Model Context Protocol）** 服务器，可在支持 MCP 的客户端中搜索、浏览、读取知识库，也能导入网页和上传、下载文件。

**完整 Gateway 配置提供 11 个工具**：8 个内置知识库工具、2 个附件工具，以及 CLI2MCP Gateway 提供的 1 个 Workspace 工具。版本变更见 [RELEASES.md](RELEASES.md)。

## 特性

- ✅ 原生使用 MCP stdio；可通过 CLI2MCP Gateway 对外提供 HTTP MCP
- ✅ 搜索、浏览、读取笔记、导入网页、上传和下载文件
- ✅ 凭证支持环境变量或本地配置文件
- ✅ 原生服务用 Node.js 运行，知识库操作调用腾讯 IMA OpenAPI

## 可用工具（完整配置为 11 个）

| 工具 | 功能 |
|---|---|
| `search_knowledge_base` | 搜索知识库列表（空 query 返回全部，含订阅库） |
| `get_knowledge_base` | 获取知识库详情（描述、推荐问题） |
| `get_knowledge_list` | 浏览知识库内容（根目录/文件夹，分页） |
| `search_knowledge` | 在知识库内按关键词搜索文档 |
| `get_media_info` | 获取条目原文/下载链接；**笔记类自动返回正文**（`note_content`） |
| `get_note_content` | 读取笔记正文（纯文本），传入 note_id |
| `get_addable_knowledge_base_list` | 获取可添加内容的知识库列表 |
| `import_urls` | 将网页或微信文章添加到知识库（写入） |
| `upload_file` | 将 Workspace 的 `inbox/` 文件上传到指定的知识库或文件夹，不覆盖同名项（需启用附件 Workspace） |
| `download_file` | 按媒体 ID 将有权限的原件保存到 Workspace 的 `exports/`，返回相对路径、大小和 SHA-256（需启用附件 Workspace） |
| `ima_workspace` | 查看 Workspace 根目录、列目录、查文件信息或读取文件，由 CLI2MCP Gateway 提供；这里的配置为只读 |

**不同配置的工具数量**：不配置 Workspace 的原生 stdio 有 8 个；设置 `IMA_WORKSPACE_PATH` 后有 10 个；再给 Gateway 配置 `workspace.path` 且服务名为 `ima`，在 `normal` 模式下有 11 个。

> **笔记读取说明**：IMA 笔记正文通过 `openapi/note/v1/get_doc_content` 读取。`get_media_info` 命中笔记（`media_id` 以 `note_` 开头）时会自动附带 `note_content` 字段；也可用 `get_note_content` 传 note_id 直读。微信文章/网页/文件类则返回可访问 URL。

## 前置要求

- **Node.js ≥ 18**（内置 fetch）
- **IMA OpenAPI 凭证**：在 https://ima.qq.com/agent-interface 获取 Client ID 和 API Key

## 安装

```bash
git clone https://github.com/drtx32/ima-mcp-server.git
cd ima-mcp-server
npm ci
```

也可下载 [GitHub Release](https://github.com/drtx32/ima-mcp-server/releases) 的源码归档，解压后运行 `npm ci`。请保留 `attachments.mjs`，即使只运行基础工具也需要它。

## 凭证配置（三选一）

### 方式 A：环境变量（推荐，配置在 MCP 客户端中）

```
IMA_CLIENT_ID=你的_client_id
IMA_API_KEY=你的_api_key
```

### 方式 B：兼容 ima-skill 的环境变量名

```
IMA_OPENAPI_CLIENTID=你的_client_id
IMA_OPENAPI_APIKEY=你的_api_key
```

### 方式 C：配置文件

```bash
mkdir -p ~/.config/ima
echo "你的_client_id" > ~/.config/ima/client_id
echo "你的_api_key" > ~/.config/ima/api_key
```

优先级：方式 A > 方式 B > 方式 C

## 附件与 Workspace

将 `IMA_WORKSPACE_PATH` 设置为服务进程可访问的绝对路径。根目录及 `inbox/`、`exports/` 要归服务运行用户所有，不对其他用户开放。上传前把文件放入 `inbox/`，只将文件名和目标知识库传给工具。下载文件保存在 `exports/`，工具不会返回签名下载链接。

CLI2MCP Gateway 的服务段示例（放入已有 Box YAML；认证与传输用 Box 自身配置）：

```yaml
services:
  ima:
    adapter: mcp-stdio
    tool_mode: normal
    command: node
    args: ["/absolute/path/to/ima-mcp-server/server.mjs"]
    env_file: ["/absolute/path/to/ima-mcp.env"]
    env:
      IMA_WORKSPACE_PATH: /absolute/path/to/ima-workspace
    workspace:
      path: /absolute/path/to/ima-workspace
```

两处 Workspace 路径使用同一个目录。Gateway 不会扩大腾讯 IMA 的访问权限；没有原文授权的订阅内容不能用这个接口下载。

## 各 MCP 客户端配置

以下配置中的路径请替换为你的实际路径。

### Claude Desktop

配置文件位置：
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "ima": {
      "command": "node",
      "args": ["C:\\Users\\你的用户名\\ima-mcp-server\\server.mjs"],
      "env": {
        "IMA_CLIENT_ID": "你的_client_id",
        "IMA_API_KEY": "你的_api_key"
      }
    }
  }
}
```

### Cursor

配置文件：`~/.cursor/mcp.json`（全局）或项目内 `.cursor/mcp.json`

```json
{
  "mcpServers": {
    "ima": {
      "command": "node",
      "args": ["/Users/你的用户名/ima-mcp-server/server.mjs"],
      "env": {
        "IMA_CLIENT_ID": "你的_client_id",
        "IMA_API_KEY": "你的_api_key"
      }
    }
  }
}
```

### Cline (VS Code)

在 Cline 设置 → MCP Servers → 添加：

```json
{
  "ima": {
    "command": "node",
    "args": ["/path/to/ima-mcp-server/server.mjs"],
    "env": {
      "IMA_CLIENT_ID": "你的_client_id",
      "IMA_API_KEY": "你的_api_key"
    },
    "disabled": false,
    "autoApprove": []
  }
}
```

### VS Code Copilot / Continue

```json
{
  "mcpServers": {
    "ima": {
      "command": "node",
      "args": ["/path/to/ima-mcp-server/server.mjs"],
      "env": {
        "IMA_CLIENT_ID": "你的_client_id",
        "IMA_API_KEY": "你的_api_key"
      }
    }
  }
}
```

### WorkBuddy

编辑 `~/.workbuddy/mcp.json`，在 `mcpServers` 中添加上述 `ima` 条目，然后在连接器管理页面点击「Trust」启用。

## 验证

配置完成后，在 agent 软件中尝试：

> "列出我的所有知识库"

如果返回知识库列表，说明配置成功。

也可手动测试协议：

```bash
node test-protocol.mjs
```

## 故障排查

| 问题 | 解决方案 |
|---|---|
| `未找到 IMA 凭证` | 检查环境变量或配置文件是否正确设置 |
| `IMA API 错误 [xxx]` | 查看 msg 内容；常见为凭证无效或权限不足 |
| Claude Desktop 未显示工具 | 重启 Claude Desktop；检查 `claude_desktop_config.json` 路径与 JSON 格式 |
| Windows 路径需双反斜杠 | JSON 中 `\` 表示一个 ``，如 `C:\\Users\\name\\...` |
| Node 版本不足 | 升级到 18+，`node -v` 确认 |
| 列表只有 8 个工具 | 原生服务未启用附件 Workspace；核对 `IMA_WORKSPACE_PATH` |
| 列表只有 10 个工具 | 已启用附件；`ima_workspace` 由 Gateway 提供，核对 Box 的 `workspace.path` |
| 下载订阅内容提示 `220030` | IMA 未授予原件权限；换有权限的知识库，或在 IMA 客户端按授权查看 |

## 与 ima-skill 的关系

| 维度 | ima-mcp-server（本项目） | ima-skill（WorkBuddy 内置） |
|---|---|---|
| 协议 | 标准 MCP，跨 agent 通用 | WorkBuddy skill 格式 |
| 适用范围 | Claude Desktop、Cursor、Cline 等 | 仅 WorkBuddy 生态 |
| 认证 | OpenAPI clientId/apiKey | 同（或 WorkBuddy OAuth 连接器） |
| 功能范围 | 知识库检索、导入、文件上传与下载；可通过 Gateway 浏览 Workspace | 知识库操作与笔记管理 |
| 传输 | stdio | 脚本调用 |

在 WorkBuddy 可使用内置 ima-skill；通过标准 MCP 连接其他客户端时，可使用本项目。

## 安全说明

- Client ID 和 API Key 用于向 `ima.qq.com` 发起 OpenAPI 请求；附件传输使用 IMA 返回的签名信息，限制目标域名和请求头，不跟随重定向。
- 不要把 API Key、签名链接或带凭据的配置提交到仓库。
- `import_urls` 的 URL 由 IMA 服务端抓取，本地不发送文件内容

## License

MIT
