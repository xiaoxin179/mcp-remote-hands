const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { Engine } = require("../dist/core"),
  { Server, utils } = require("ssh2"),
  fs=require('node:fs');
test("SSH host verification, isolated sessions, approval and output", async (t) => {
  let data=Buffer.alloc(0)
  const server = new Server(
    { hostKeys: [utils.generateKeyPairSync("ed25519").private] },
    (client) => {
      client
        .on("authentication", (ctx) => ctx.accept())
        .on("ready", () =>
          client.on("session", (accept) => {
            accept().on('sftp',accept=>{
              const s=accept()
              s.on('OPEN',i=>s.handle(i,Buffer.from('test')))
              s.on('CLOSE',i=>s.status(i,0))
              s.on('WRITE',(i,h,offset,b)=>{data=Buffer.concat([data.subarray(0,offset),b]);s.status(i,0)})
              s.on('READ',(i,h,offset,len)=>offset>=data.length?s.status(i,1):s.data(i,data.subarray(offset,offset+len)))
            }).on("exec", (accept, reject, info) => {
              const stream = accept();
              stream.write("received " + info.command);
              stream.exit(0);
              stream.end();
            });
          }),
        );
    },
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  let host = {
    enabled: true,
    id: "fixture",
    name: "fixture",
    user: "fixture",
    address: "127.0.0.1",
    port: server.address().port,
    password: "fixture",
  };
  let allow = false;
  const engine = new Engine(
    () => [host],
    async (req) => !!req.fingerprint || allow,
    () => {},
    (h, p) => (h.pin = p),
  );
  const { session } = await engine.run(
    { tool: "connect", host: "fixture" },
    "a",
  );
  t.after(() => engine.run({ tool: "disconnect", session }, "a"));
  assert.match(host.pin, /^SHA256:/);
  const run = (tool, opts = {}) => engine.run({ session, tool, ...opts }, "a");
  await assert.rejects(engine.run({ tool: "system", session }, "b"));
  await assert.rejects(run("exec", { command: "echo hello" }));
  await assert.rejects(run("write", { path: "/example", command: "new" }));
  allow = true;
  const { job } = await run("exec", { command: "echo hello" });
  let out;
  for (let i = 0; i < 50; i++) {
    out = await run("output", { job });
    if (out.state !== "running") break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(out.output, "received echo hello");
  assert.equal(out.code, 0);
  const temp=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'rh-transfer-'))
  const dest=temp+'/received'
  const uploaded=await run('upload',{path:'/fixture',dest:__filename})
  const downloaded=await run('download',{path:'/fixture',dest})
  assert.equal(uploaded.sha256,downloaded.sha256)
  assert.deepEqual(fs.readFileSync(dest),fs.readFileSync(__filename))
  fs.unlinkSync(dest)
  fs.rmdirSync(temp)
});
