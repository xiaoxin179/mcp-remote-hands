import { ipcRenderer, contextBridge } from "electron";
contextBridge.exposeInMainWorld("hands", {
  call: (method, arg) => ipcRenderer.invoke("call", method, arg),
  on: (fn) => ipcRenderer.on("update", (_, v) => fn(v)),
  localPath: (file) => require("electron").webUtils.getPathForFile(file),
});
