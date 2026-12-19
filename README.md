# RemoteHands

[简体中文](README.zh-CN.md) · [Windows releases](https://github.com/xiaoxin179/mcp-remote-hands/releases)

A local Windows desktop for SSH operations by humans and MCP clients. Vue and Electron provide the host inventory, approval queue, terminal, SFTP browser and activity log. The desktop owns SSH connections. Each stdio client has its own sessions over a local named pipe. No remote agent required.

## Quick start

1. Download the unsigned Windows x64 installer from Releases. Compare the SHA-256 digest using Get-FileHash. Keep the desktop running in the tray.
2. Add an SSH host with a password or key file. Check MCP only for targets you want agents to access. Verify the first fingerprint against a trusted source. For key rotation, verify independently and recreate the host.
3. Copy the generated settings into Codex, Cursor or Claude Desktop. Restart the client. The installed runtime runs the stdio entry directly, without a separate Node installation.
4. Ask for list_hosts, then connect with the host ID, run system, and request output by job ID. See [examples](examples/operations.md).

## Trust model

Every local client running as your OS user can use enabled hosts. Use a dedicated least-privilege SSH account. Read tools can access files and logs available to that account. Arbitrary commands, terminal input, transfers, writes and MQL execution require approval. Review exact paths and commands. Manual desktop actions run immediately. Approval expires after 120 seconds.

OS-protected host settings contain the private key path and optional password. The short-lived IPC endpoint is in the user profile. History stores up to 3,000 events for up to 30 days, with metadata only. Live output may contain sensitive data despite best-effort masking. Closing a channel does not guarantee termination of detached processes.

## Development

Windows x64, Node 22.12+ and npm. Run npm ci, npm test, npm start. Use npm run pack for an NSIS installer. See [architecture](docs/architecture.md).

Adapted from [ssh-mcp-sessions](https://github.com/fryjustinc/ssh-mcp-sessions). MIT, upstream attribution retained in LICENSE. No automatic import of old host credentials.
