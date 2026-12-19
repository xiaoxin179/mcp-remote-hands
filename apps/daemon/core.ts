import { Client } from "ssh2";
import { randomUUID as id, createHash } from "node:crypto";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import { tools, readOnly, redact } from "../../packages/shared";
import { launch } from "../../extensions/mql";
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
const hash = async (stream) => {
  let h = createHash("sha256");
  for await (const b of stream) h.update(b);
  return h.digest("hex");
};
function call(o, k, ...a) {
  return new Promise<any>((ok, no) =>
    o[k](...a, (e, v) => (e ? no(e) : ok(v))),
  );
}
export class Engine {
  sessions = new Map();
  jobs = new Map();
  constructor(
    public hosts,
    public approve,
    public emit,
    public pin,
  ) {}
  async run(a, owner = "desktop") {
    let op = id(),
      start = Date.now(),
      s = this.sessions.get(a.session),
      host = s?.host || this.hosts().find((h) => h.id === a.host);
    const event = (state, output = "", extra = {}) =>
      owner === "desktop" && a.tool === "input"
        ? undefined
        : this.emit({
            op,
            state,
            time: Date.now(),
            duration: Date.now() - start,
            host: host?.name,
            session: a.session,
            tool: a.tool,
            owner,
            detail: redact(JSON.stringify(a)).slice(0, 2000),
            output:
              owner === "desktop" && state === "stream" && a.tool === "terminal"
                ? String(output)
                : redact(String(output)).slice(-4000),
            ...extra,
          });
    try {
      if (!Object.hasOwn(tools, a.tool)) throw Error("Unknown tool");
      if (a.tool === "list_hosts")
        return this.hosts().map(({ id, name, group }) => ({ id, name, group }));
      if (a.tool === "sessions")
        return [...this.sessions]
          .filter(([k, x]) => x.owner === owner)
          .map(([session, x]) => ({ session, host: x.host.name }));
      if (!host || (!host.enabled && owner !== "desktop"))
        throw Error("Host unavailable");
      if (a.tool !== "connect" && (!s || s.owner !== owner))
        throw Error("Invalid session");
      event("requested");
      if (
        owner !== "desktop" &&
        !readOnly.has(a.tool) &&
        !(await this.approve({ op, host: host.name, ...a }))
      )
        throw Error("Approval denied or expired");
      if (!this.hosts().includes(host)) throw Error("Host removed");
      if (s && this.sessions.get(a.session) !== s) throw Error("Disconnected");
      let result = await this.execute(a, owner, s, host, event, op);
      event(result?.job ? "started" : "done", JSON.stringify(result));
      return result;
    } catch (e) {
      event("error", e.message);
      throw e;
    }
  }
  async execute(a, owner, s, h, event, op) {
    let { tool: t, path: p, command: c = "", dest, session } = a;
    if (t === "connect") {
      const conn = new Client(),
        sid = id();
      let fingerprint = "";
      await new Promise<void>((ok, no) => {
        conn
          .on("error", no)
          .once("ready", ok)
          .once("close", () => {
            this.sessions.delete(sid);
            no(Error("Disconnected"));
            event("closed", "", { session: sid });
          });
        conn.connect({
          host: h.address,
          port: Number(h.port) || 22,
          username: h.user,
          ...(h.key
            ? {
                privateKey: fs.readFileSync(h.key),
                passphrase: h.password || undefined,
              }
            : { password: h.password }),
          keepaliveInterval: 15000,
          readyTimeout: 125000,
          hostVerifier: (key, cb) => {
            fingerprint =
              "SHA256:" +
              createHash("sha256")
                .update(key)
                .digest("base64")
                .replace(/=+$/, "");
            if (h.pin) return cb(h.pin === fingerprint);
            this.approve({
              op,
              host: h.name,
              address: h.address,
              port: h.port,
              fingerprint,
            }).then(cb, () => cb(false));
          },
        });
      });
      if (!this.hosts().includes(h) || (h.pin && h.pin !== fingerprint)) {
        conn.end();
        throw Error("Host changed");
      }
      if (!h.pin) this.pin(h, fingerprint);
      this.sessions.set(sid, { conn, owner, host: h });
      return { session: sid };
    }
    if (t === "disconnect") {
      s.conn.end();
      this.sessions.delete(session);
      return { session };
    }
    if (["output", "cancel", "input", "mql_exec", "mql_stop"].includes(t)) {
      let j = this.jobs.get(t.startsWith("mql") ? s.mql : a.job);
      if (!j || j.session !== session) throw Error("Unknown job");
      if (t === "output") {
        let offset = Math.max(a.offset || 0, j.base);
        return {
          job: j.id,
          offset,
          output: j.text.slice(offset - j.base, offset - j.base + 8192),
          next: Math.min(offset + 8192, j.base + j.text.length),
          state: j.state,
          code: j.code,
        };
      }
      if (t === "cancel" || t === "mql_stop") {
        j.stream.close();
        return { closed: j.id };
      }
      if (j.state !== "running" || !["terminal", "mql_start"].includes(j.tool))
        throw Error("Not interactive");
      j.stream.write(t === "input" ? c : c.trimEnd() + "\n");
      return { job: j.id, offset: j.base + j.text.length };
    }
    if (
      [
        "list",
        "read",
        "write",
        "mkdir",
        "move",
        "remove",
        "upload",
        "download",
      ].includes(t)
    ) {
      if (!p) throw Error("Missing path");
      let f = await call(s.conn, "sftp");
      try {
        if (t === "list")
          return (await call(f, "readdir", p))
            .map((x) => ({
              name: x.filename,
              dir: x.attrs.isDirectory(),
              size: x.attrs.size,
            }))
            .slice(a.offset || 0, (a.offset || 0) + 200);
        if (t === "read") {
          let stat = await call(f, "stat", p);
          if (!stat.isFile() || stat.size > 1048576)
            throw Error("Expected regular file <= 1 MiB");
          return (await call(f, "readFile", p)).toString();
        }
        if (["upload", "download"].includes(t)) {
          let up = t === "upload",
            source = () =>
              up ? fs.createReadStream(dest) : f.createReadStream(p),
            target = () =>
              up ? f.createReadStream(p) : fs.createReadStream(dest);
          await pipeline(
            source(),
            up
              ? f.createWriteStream(p, { flags: "wx" })
              : fs.createWriteStream(dest, { flags: "wx" }),
          );
          let digest = await hash(source());
          if (digest !== (await hash(target())))
            throw Error("Checksum mismatch");
          return { sha256: digest };
        }
        if (t === "write") await call(f, "writeFile", p, Buffer.from(c));
        if (t === "move") await call(f, "rename", p, dest);
        if (t === "mkdir") await call(f, "mkdir", p);
        if (t === "remove") await call(f, "unlink", p);
        return { ok: true };
      } finally {
        f.end();
      }
    }
    const commands = {
      system: "uptime; free -h",
      disk: "df -h",
      processes: "ps -eo pid,user,pcpu,pmem,comm --sort=-pcpu | head -101",
      logs: "tail -n 100 -F -- " + quote(p || ""),
      exec: (a.cwd ? "cd -- " + quote(a.cwd) + " && " : "") + c,
    };
    if (
      t === "service" &&
      ["status", "start", "stop", "restart"].includes(c) &&
      /^[\w@.-]+$/.test(p || "")
    )
      commands[t] = "systemctl --no-pager " + c + " -- " + quote(p);
    if (t === "kill" && /^[1-9]\d*$/.test(c)) commands[t] = "kill -TERM " + c;
    let interactive = ["mql_start", "terminal"].includes(t);
    if (t === "mql_start" && this.jobs.get(s.mql)?.state === "running")
      throw Error("MQL already running");
    if (!interactive && !commands[t]) throw Error("Invalid command");
    let stream = interactive
      ? await call(s.conn, "shell", {
          term: "xterm-256color",
          cols: 100,
          rows: 26,
        })
      : await call(s.conn, "exec", commands[t]);
    let j = {
      session,
      stream,
      id: op,
      base: 0,
      text: "",
      state: "running",
      code: null,
      tool: t,
    };
    this.jobs.set(op, j);
    const append = (b) => {
      j.text += b;
      if (j.text.length > 1048576) {
        j.base += j.text.length - 1048576;
        j.text = j.text.slice(-1048576);
      }
      event("stream", b, { job: op });
    };
    for (let channel of [stream, stream.stderr]) {
      channel.setEncoding("utf8");
      channel.on("data", append);
      channel.on("error", (e) => append(e.message));
    }
    let timer;
    if (!interactive && t !== "logs")
      timer = setTimeout(
        () => {
          j.state = "timeout";
          stream.close();
        },
        1000 * Math.max(1, Math.min(a.timeout || 60, 3600)),
      );
    stream.on("close", (code) => {
      clearTimeout(timer);
      j.code = code;
      if (j.state === "running") j.state = code === 0 ? "done" : "closed";
      event(j.state, "exit " + code, { job: op });
      setTimeout(() => this.jobs.delete(op), 600000).unref();
    });
    if (t === "mql_start") {
      s.mql = op;
      stream.write(launch("__MQL_EOC__"));
    }
    return { job: op, session, state: j.state };
  }
}
