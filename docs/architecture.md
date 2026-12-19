# Runtime

The desktop main process hosts the daemon. Only the sandboxed local renderer can approve requests via IPC. The stdio bridge uses a per-launch capability stored under the user's profile. Never share the pipe file. Session ownership is per bridge connection. Restart MCP clients after restarting the desktop.

Extend packages/shared with a tool description, add the input schema in apps/mcp-server and implement dispatch in apps/daemon. Default policy requests approval. Only add fixed read operations to readOnly. MQL runs in a separate SSH shell with an end marker. Linux helpers assume GNU utilities and systemd. File transfers require SFTP.

Compatibility: new names and job-based responses replace the upstream protocol. Recreate hosts manually. No unauthenticated HTTP monitor is opened.
