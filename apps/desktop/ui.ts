import { createApp, computed, reactive, ref, onMounted } from "vue";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "./ui.css";
import { render } from "../../dist/render";
const api = window.hands;
const app = createApp({
  render,
  setup() {
    const en = ref(localStorage.lang === "en"),
      l = (cn, us) => (en.value ? us : cn);
    const nav = [
      "概览|Overview",
      "服务器|Hosts",
      "实时监控|Live",
      "终端|Terminal",
      "文件|Files",
      "审批|Approvals",
      "历史|History",
      "设置|Settings",
    ];
    let page = ref(0),
      state = reactive({ hosts: [], pending: [], history: [] }),
      events = ref([]),
      error = ref(""),
      sessions = ref([]),
      sid = ref(""),
      job = ref(""),
      folder = ref("."),
      files = ref([]),
      edit = ref(""),
      content = ref(""),
      filter = ref(""),
      result = ref(""),
      busy = ref(false);
    const blank = () => ({
      id: "",
      resetAuth: false,
      name: "",
      address: "",
      port: 22,
      user: "",
      password: "",
      group: "",
      key: "",
      enabled: false,
    });
    const form = reactive(blank()),
      editor = ref(false),
      saving = ref(false),
      notice = ref(""),
      search = ref("");
    const identity = (h) =>
      JSON.stringify([
        h.address.trim().toLowerCase(),
        Number(h.port),
        h.user.trim(),
      ]);
    const original = computed(() => state.hosts.find((h) => h.id === form.id));
    const changed = computed(
      () => !!original.value && identity(original.value) !== identity(form),
    );
    const duplicate = (h) =>
      state.hosts.some((x) => x.id !== h.id && identity(x) === identity(h));
    const conflict = computed(
      () => (!form.id || changed.value) && duplicate(form),
    );
    const visible = computed(() =>
      state.hosts.filter((h) =>
        [h.name, h.group, h.address, h.user, h.port]
          .join(" ")
          .toLowerCase()
          .includes(search.value.trim().toLowerCase()),
      ),
    );
    const ready = computed(
      () =>
        !saving.value &&
        !conflict.value &&
        form.name.trim() &&
        form.address.trim() &&
        form.user.trim() &&
        Number.isInteger(form.port) &&
        form.port > 0 &&
        form.port <= 65535 &&
        (form.password ||
          form.key ||
          (original.value &&
            !changed.value &&
            !form.resetAuth &&
            (original.value.hasKey || original.value.hasPassword))) &&
        (!original.value ||
          form.password ||
          form.key ||
          ["name", "group", "address", "port", "user", "enabled"].some(
            (k) => form[k] !== original.value[k],
          )),
    );
    function begin(h = null) {
      if (saving.value) return;
      page.value = 1;
      notice.value = "";
      error.value = "";
      Object.assign(form, blank());
      if (h)
        for (const k of [
          "id",
          "name",
          "group",
          "address",
          "port",
          "user",
          "enabled",
        ])
          form[k] = h[k];
      editor.value = true;
    }
    function cancel() {
      Object.assign(form, blank());
      editor.value = false;
    }
    async function choose() {
      const key = await call("pick");
      if (key) {
        form.key = key;
        form.resetAuth = false;
      }
    }
    async function remove(h) {
      if (
        saving.value ||
        !confirm(
          l(
            "移除本地配置并断开相关会话？",
            "Remove this profile and disconnect its sessions?",
          ) +
            "\n" +
            h.name +
            " · " +
            h.id.slice(0, 8),
        )
      )
        return;
      saving.value = true;
      try {
        await call("delete", h.id);
        if (form.id === h.id) cancel();
        notice.value = l("已移除", "Removed");
        await refresh();
      } finally {
        saving.value = false;
      }
    }
    const call = async (k, a = null) => {
      error.value = "";
      try {
        return await api.call(k, JSON.parse(JSON.stringify(a)));
      } catch (e) {
        error.value = e.message;
        throw e;
      }
    };
    async function refresh() {
      Object.assign(state, await call("state"));
      sessions.value = await call("run", { tool: "sessions" });
    }
    const local = ref({ files: [] }),
      terms = new Map();
    async function browse(dir) {
      local.value = await call("local", dir);
    }
    async function switchSession(id) {
      sid.value = id;
      job.value = terms.get(id) || "";
      term.reset();
      if (job.value) {
        let x = await run("output", { job: job.value });
        term.write(x.output);
      }
      page.value = 3;
      term.focus();
    }
    const term = new Terminal({
      cols: 100,
      rows: 26,
      fontSize: 14,
      theme: { background: "#101a2a" },
      allowProposedApi: false,
    });
    function run(tool, opts = {}) {
      return call("run", { tool, session: sid.value, ...opts });
    }
    async function connect(host) {
      busy.value = true;
      try {
        sid.value = (await run("connect", { host })).session;
        await refresh();
        page.value = 3;
        await shell();
      } finally {
        busy.value = false;
      }
    }
    async function shell() {
      if (job.value) await run("cancel", { job: job.value });
      term.reset();
      job.value = (await run("terminal")).job;
      terms.set(sid.value, job.value);
      term.focus();
    }
    async function close() {
      await run("disconnect");
      sid.value = "";
      job.value = "";
      term.reset();
      await refresh();
      page.value = 1;
    }
    async function list(p) {
      files.value = await run("list", { path: p });
      folder.value = p;
      edit.value = "";
    }
    const join = (n) => folder.value.replace(/\/$/, "") + "/" + n;
    async function open(f) {
      let p = join(f.name);
      if (f.dir) return list(p);
      content.value = await run("read", { path: p });
      edit.value = p;
    }
    async function transfer(name, source) {
      let dest = source || (await call(name ? "save" : "pick", name || ""));
      if (!dest) return;
      let path = join(name || dest.split(/[\\/]/).pop());
      result.value = (
        await run(name ? "download" : "upload", { path, dest })
      ).sha256;
      await browse(local.value.dir);
      await list(folder.value);
    }
    async function add() {
      if (!ready.value) return;
      saving.value = true;
      try {
        await call("host", form);
        notice.value = form.name + l(" 已保存", " saved");
        search.value = "";
        cancel();
        await refresh();
      } finally {
        saving.value = false;
      }
    }
    async function action(k, a) {
      await call(k, a);
      await refresh();
    }
    async function check(tool) {
      const r = await run(tool);
      page.value = 2;
    }
    onMounted(async () => {
      term.open(document.getElementById("term"));
      term.onData((command) => {
        if (job.value) run("input", { job: job.value, command });
      });
      api.on((v) => {
        if (v.pending) {
          state.pending = v.pending;
          if (v.pending.length) page.value = 5;
        }
        const e = v.event;
        if (!e) return;
        if (e.state === "stream" && e.job === job.value) {
          term.write(e.output);
          return;
        }
        events.value.unshift(e);
        events.value.length = Math.min(300, events.value.length);
        if (e.state === "closed") {
          if (e.session === sid.value && !e.job) {
            sid.value = "";
            job.value = "";
            term.reset();
          }
          refresh();
        }
      });
      await refresh();
    });
    function lang() {
      en.value = !en.value;
      localStorage.lang = en.value ? "en" : "zh";
    }
    function navigate(i) {
      if (i !== 1 && !saving.value) cancel();
      search.value = "";
      notice.value = "";
      page.value = i;
      filter.value = "";
      refresh();
      if (i === 4 && sid.value) {
        browse();
        list(folder.value);
      }
      if (i === 3) term.focus();
    }
    return {
      local,
      browse,
      switchSession,
      nav,
      l,
      en,
      lang,
      page,
      state,
      events,
      sessions,
      sid,
      form,
      editor,
      begin,
      cancel,
      choose,
      remove,
      notice,
      saving,
      search,
      visible,
      ready,
      duplicate,
      conflict,
      changed,
      original,
      folder,
      files,
      edit,
      content,
      result,
      filter,
      error,
      busy,
      connect,
      close,
      add,
      action,
      navigate,
      open,
      transfer,
      list,
      shell,
      check,
      run,
      call,
      job,
    };
  },
});
app.config.errorHandler = (e) => console.error(e.message);
app.mount("#app");
