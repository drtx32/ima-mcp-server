# 版本记录

## [v1.1.2](https://github.com/drtx32/ima-mcp-server/releases/tag/v1.1.2)

- 内置支持 IMA 共享库原件域名 `skb.ima.myqcloud.com`，不需要为该域额外配置环境变量。
- 只在指定的 IMA 资源域允许腾讯签名请求头。订阅权限、下载边界及 Gateway 无变化。

## [v1.1.1](https://github.com/drtx32/ima-mcp-server/releases/tag/v1.1.1)

- 为七个读取类工具补齐只读标注。导入、上传及写入 Workspace 的下载仍是有副作用的操作。
- 将可选的附件上传和下载纳入版本发布，保持既有工具名称、参数及结构化输出。
