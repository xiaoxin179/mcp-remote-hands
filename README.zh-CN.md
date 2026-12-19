# RemoteHands 远程之手

面向 Windows x64 的 SSH 运维桌面软件，支持人工终端和 AI 工具调用。服务器无需安装代理。

1. 下载 [安装包](https://github.com/xiaoxin179/mcp-remote-hands/releases)，用 Get-FileHash 比对 SHA-256。首版未签名。
2. 添加服务器，填写分组、地址、端口、用户和密码或私钥。需要授权 AI 的主机才勾选 MCP。首次连接请通过可信渠道核对主机指纹。
3. 在设置中复制 Codex 或 Cursor、Claude Desktop 配置，重启客户端。保持桌面软件运行，退出托盘后连接关闭。安装版无需另装 Node.js。
4. 让 AI 列出主机、连接、查看系统信息，再按任务 ID 读输出。参见[调用示例](examples/operations.md)。

## 授权边界

本机同一 Windows 用户的客户端可访问已启用主机。建议使用最小权限账号。读取文件、日志等预定义查询可自动运行，权限范围取决于 SSH 账号。写入、文件传输、任意命令、交互输入与 MQL 执行需人工确认，120 秒超时拒绝。桌面手工操作直接执行。

凭据由操作系统保护。历史仅保存操作元数据，最长 30 天、最多 3000 条。实时监控采用尽力脱敏，仍可能出现敏感输出。关闭 SSH 通道不能保证后台进程终止。更换服务器密钥时，独立核实后移除并重新添加主机。

## 开发与打包

使用 Windows x64 和 Node 22.12+。依次执行 npm ci、npm test、npm start。npm run pack 生成安装包。基于 ssh-mcp-sessions 二次开发，保留上游 MIT 声明。
