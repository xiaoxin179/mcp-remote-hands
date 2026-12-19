const { spawn } = require("child_process"),
  { test } = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("path"),
  fs = require("fs"),
  os = require("os");
test("desktop and stdio MCP handshake", { timeout: 30000 }, async (t) => {
  const exe = process.env.HANDS_EXE || require("electron");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hands-test-"));
  const args = [
    ...(process.env.HANDS_EXE ? [] : ["."]),
    "--user-data-dir=" + dir,
  ];
  const desktop = spawn(exe, args, {
    windowsHide: true,
    stdio: ["ignore", "ignore", "inherit"],
  });
  t.after(() => desktop.kill());
  for (let i = 0; i < 120 && !fs.existsSync(path.join(dir, "pipe")); i++)
    await new Promise((r) => setTimeout(r, 100));
  assert.ok(fs.existsSync(path.join(dir, "pipe")));
  const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
  const {
    StdioClientTransport,
  } = require("@modelcontextprotocol/sdk/client/stdio.js");
  const c = new Client({ name: "probe", version: "1" });
  const transport = new StdioClientTransport({
    command: exe,
    args: [
      process.env.HANDS_EXE
        ? path.join(path.dirname(exe), "resources/app.asar/dist/client.js")
        : path.resolve("dist/client.js"),
      path.join(dir, "pipe"),
    ],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  t.after(() => c.close());
  await c.connect(transport);
  assert.ok((await c.listTools()).tools.length >= 24);
  assert.equal(
    (await c.callTool({ name: "list_hosts", arguments: {} })).content[0].text,
    "[]",
  );
});
