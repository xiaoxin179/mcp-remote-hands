import fs from "node:fs";
import { serve } from "./index";
serve(JSON.parse(fs.readFileSync(process.argv[2], "utf8"))).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
