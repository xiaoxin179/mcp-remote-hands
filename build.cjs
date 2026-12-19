const es = require("esbuild"),
  fs = require("fs");
fs.mkdirSync("dist", { recursive: true });
fs.writeFileSync(
  "dist/render.js",
  require("@vue/compiler-dom").compile(
    fs.readFileSync("apps/desktop/view.html", "utf8"),
    { mode: "module" },
  ).code,
);
es.buildSync({
  entryPoints: [
    "apps/desktop/main.ts",
    "apps/desktop/preload.ts",
    "apps/daemon/core.ts",
  ],
  platform: "node",
  packages: "external",
  bundle: true,
  outdir: "dist",
  entryNames: "[name]",
});
es.buildSync({
  entryPoints: ["apps/desktop/ui.ts"],
  bundle: true,
  outfile: "dist/ui.js",
  define: {
    "process.env.NODE_ENV": '"production"',
    __VUE_OPTIONS_API__: "true",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
  },
});
fs.copyFileSync("apps/desktop/index.html", "dist/index.html");

es.buildSync({
  entryPoints: ["apps/mcp-server/client.ts"],
  platform: "node",
  bundle: true,
  outfile: "dist/client.js",
});
