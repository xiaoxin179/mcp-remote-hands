import {
  app,
  ipcMain,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  safeStorage,
  Notification,
  dialog,
} from "electron";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { Engine } from "../daemon/core";

const file = (n) => path.join(app.getPath("userData"), n);
function save(n, v) {
  const tmp = file(n) + ".tmp";
  fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(v)));
  fs.renameSync(tmp, file(n));
}
function load(n, f) {
  return fs.existsSync(file(n))
    ? JSON.parse(safeStorage.decryptString(fs.readFileSync(file(n))))
    : f;
}
let win,
  tray,
  quitting = false;
const dataDir =
  app.commandLine.getSwitchValue("user-data-dir") || app.getPath("userData");
const endpoint = path.join(dataDir, "pipe");
async function start() {
  if (!safeStorage.isEncryptionAvailable())
    throw Error("OS protected storage unavailable");
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on("second-instance", () => win?.show());
  let hosts = load("hosts", []),
    history = load("audit", []),
    pending = new Map();
  function flush() {
    history = history
      .filter((e) => Date.now() - e.time < 2592000000)
      .slice(-3000);
    save("audit", history);
  }
  flush();
  const send = (v) => {
    if (win && !win.isDestroyed()) win.webContents.send("update", v);
  };
  const engine = new Engine(
    () => hosts,
    (req) =>
      new Promise((resolve) => {
        const finish = (ok) => {
          clearTimeout(timer);
          pending.delete(req.op);
          resolve(ok);
          send({ pending: [...pending.values()].map((v) => v.req) });
        };
        const timer = setTimeout(() => finish(false), 120000);
        pending.set(req.op, { req, finish });
        send({ pending: [...pending.values()].map((v) => v.req) });
        win.show();
        new Notification({
          title: "RemoteHands",
          body: "Approval • " + req.host,
        }).show();
      }),
    (e) => {
      send({ event: e });
      if (e.state !== "stream") {
        history.push({ ...e, detail: undefined, output: undefined });
        if (history.length > 3000) history.shift();
      }
    },
    (h, pin) => {
      h.pin = pin;
      save("hosts", hosts);
    },
  );
  setInterval(flush, 60000);
  const pipe = "\\\\.\\pipe\\remotehands-" + randomUUID();
  const token = randomUUID();
  net
    .createServer((socket) => {
      let authenticated = false;
      let buf = "",
        owner = randomUUID();
      socket.setEncoding("utf8");
      socket.on("error", () => socket.destroy());
      socket.on("close", () => {
        for (const s of engine.sessions.values())
          if (s.owner === owner) s.conn.end();
      });
      socket.on("data", (chunk) => {
        buf += chunk;
        if (buf.length > 2097152) return socket.destroy();
        while (buf.includes("\n")) {
          const i = buf.indexOf("\n");
          let req;
          try {
            req = JSON.parse(buf.slice(0, i));
          } catch {
            return socket.destroy();
          }
          buf = buf.slice(i + 1);
          if (!authenticated) {
            if (req.token !== token) return socket.destroy();
            authenticated = true;
            continue;
          }
          const reply = (v) =>
            socket.write(JSON.stringify({ id: req.id, ...v }) + "\n");
          engine.run(req.a, owner).then(
            (result) => {
              if (socket.destroyed && req.a.tool === "connect")
                engine.sessions.get(result.session)?.conn.end();
              else reply({ result });
            },
            (e) => reply({ error: e.message }),
          );
        }
      });
    })
    .listen(pipe, () =>
      fs.writeFileSync(endpoint, JSON.stringify({ pipe, token }), {
        mode: 0o600,
      }),
    );
  ipcMain.handle("call", async (ev, k, a) => {
    if (
      ev.sender !== win.webContents ||
      ev.senderFrame !== win.webContents.mainFrame
    )
      throw Error("Invalid sender");
    if (k === "state")
      return {
        hosts: hosts.map(({ password, key, ...v }) => ({
          ...v,
          hasKey: !!key,
          hasPassword: !!password,
        })),
        history,
        pending: [...pending.values()].map((v) => v.req),
        auto: app.getLoginItemSettings().openAtLogin,
        config: JSON.stringify(
          {
            mcpServers: {
              remotehands: {
                command: process.execPath,
                args: [path.join(__dirname, "client.js"), endpoint],
                env: { ELECTRON_RUN_AS_NODE: "1" },
              },
            },
          },
          null,
          2,
        ),
      };
    if (k === "run") return engine.run(a);
    if (k === "approve") pending.get(a.op)?.finish(a.ok);
    if (k === "host" || k === "delete") {
      const deleting = k === "delete",
        id = deleting ? a : a.id;
      const old = hosts.find((h) => h.id === id);
      if ((id || deleting) && !old) throw Error("Host not found");
      let next = hosts.filter((h) => h !== old);
      if (!deleting) {
        const name = a.name.trim(),
          user = a.user.trim(),
          address = a.address.trim().toLowerCase(),
          port = Number(a.port);
        if (
          !name ||
          !user ||
          !address ||
          !Number.isInteger(port) ||
          port < 1 ||
          port > 65535
        )
          throw Error("Invalid SSH host");
        const endpoint = (h) =>
          JSON.stringify([
            h.address.trim().toLowerCase(),
            Number(h.port),
            h.user.trim(),
          ]);
        const changed =
          old && endpoint(old) !== endpoint({ address, port, user });
        if (
          (!old || changed) &&
          next.some((h) => endpoint(h) === endpoint({ address, port, user }))
        )
          throw Error("Duplicate SSH host");
        const keep = old && !changed && !a.resetAuth && !a.key;
        const item = {
          id: old?.id || randomUUID(),
          name,
          user,
          address,
          port,
          group: a.group.trim(),
          enabled: a.enabled === true,
          key: a.key || (keep ? old.key : ""),
          password: a.password || (keep ? old.password : ""),
          pin: changed ? undefined : old?.pin,
        };
        if (!item.key && !item.password) throw Error("Credentials required");
        next = old
          ? hosts.map((h) => (h === old ? item : h))
          : [...hosts, item];
      }
      save("hosts", next);
      hosts = next;
      if (old)
        for (const [sid, session] of engine.sessions)
          if (session.host === old) {
            engine.sessions.delete(sid);
            session.conn.end();
          }
      return true;
    }
    if (k === "auto") app.setLoginItemSettings({ openAtLogin: a });
    if (k === "clear") {
      history = [];
      flush();
    }
    if (k === "local") {
      const dir = path.resolve(a || app.getPath("downloads"));
      return {
        dir,
        parent: path.dirname(dir),
        files: fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((x) => x.isDirectory() || x.isFile())
          .map((x) => ({
            name: x.name,
            path: path.join(dir, x.name),
            dir: x.isDirectory(),
          })),
      };
    }
    if (k === "pick")
      return (await dialog.showOpenDialog(win, { properties: ["openFile"] }))
        .filePaths[0];
    if (k === "save")
      return (
        await dialog.showSaveDialog(win, { defaultPath: path.basename(a) })
      ).filePath;
  });
  win = new BrowserWindow({
    width: 1250,
    height: 810,
    minWidth: 990,
    minHeight: 680,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  app.on("before-quit", () => {
    quitting = true;
    flush();
    fs.rmSync(endpoint, { force: true });
  });
  tray = new Tray(
    nativeImage.createFromPath(process.execPath).isEmpty()
      ? await app.getFileIcon(process.execPath)
      : nativeImage.createFromPath(process.execPath),
  );
  tray.setToolTip("RemoteHands");
  tray.on("click", () => win.show());
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "RemoteHands", click: () => win.show() },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  await win.loadFile(path.join(__dirname, "index.html"));
  if (
    !(await win.webContents.executeJavaScript(
      "!!document.querySelector('main header')",
    ))
  )
    throw Error("Desktop did not render");
}
app
  .whenReady()
  .then(start)
  .catch((e) => {
    console.error(e.message);
    app.exit(1);
  });
