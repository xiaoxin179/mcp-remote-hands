import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import net from "node:net";
import { tools } from "../../packages/shared";
export async function serve({ pipe, token }) {
  const socket = net.connect(pipe),
    pending = new Map();
  socket.write(JSON.stringify({ token }) + "\n");
  let buffer = "",
    seq = 0;
  socket.setEncoding("utf8");
  socket.on("data", (x) => {
    buffer += x;
    while (buffer.includes("\n")) {
      let i = buffer.indexOf("\n"),
        r = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      pending.get(r.id)?.({
        isError: !!r.error,
        content: [{ type: "text", text: JSON.stringify(r.error || r.result) }],
      });
      pending.delete(r.id);
    }
  });
  socket.on("error", () => process.exit(1));
  socket.on("close", () => process.exit(0));
  const m = new McpServer({ name: "remotehands", version: "0.1.0" });
  const str = z.string().optional();
  for (const [tool, desc] of Object.entries(tools)) {
    const shape: any =
      tool === "connect"
        ? { host: z.string() }
        : ["sessions", "list_hosts"].includes(tool)
          ? {}
          : { session: z.string() };
    if (["input", "cancel", "output"].includes(tool)) shape.job = z.string();
    if (
      ["exec", "input", "write", "kill", "service", "mql_exec"].includes(tool)
    )
      shape.command = z.string();
    if (
      [
        "service",
        "logs",
        "list",
        "read",
        "write",
        "mkdir",
        "move",
        "remove",
        "upload",
        "download",
      ].includes(tool)
    )
      shape.path = z.string();
    if (["upload", "download", "move"].includes(tool)) shape.dest = z.string();
    if (tool === "exec") {
      shape.cwd = str;
      shape.timeout = z.number().positive().optional();
    }
    if (["output", "list"].includes(tool))
      shape.offset = z.number().int().nonnegative().optional();
    m.tool(
      tool,
      desc + ". For job results poll output with session, job and offset.",
      shape,
      async (args) =>
        new Promise<any>((resolve) => {
          let id = ++seq;
          pending.set(id, resolve);
          socket.write(JSON.stringify({ id, a: { ...args, tool } }) + "\n");
        }),
    );
  }
  m.server.onclose = () => socket.end();
  await m.connect(new StdioServerTransport());
}
