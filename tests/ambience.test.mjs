#!/usr/bin/env node
/**
 * Ambient sound: which screen calls for which scene.
 *
 *   node tests/ambience.test.mjs
 */
import { readFileSync } from "node:fs";
import { sceneFor } from "../assets/ambience.js";

let bad = 0;
const ok = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!cond) bad += 1;
};

ok("the yard by day has wind and birds", sceneFor("yard", false) === "yard-day");
ok("the yard after dark has crickets", sceneFor("yard", true) === "yard-dusk");
ok("the breeding barn sounds like the yard", sceneFor("breeding", false) === "yard-day" && sceneFor("breeding", true) === "yard-dusk");
ok("the racing screens sound like the course, day or night", sceneFor("racing", false) === "course" && sceneFor("goings", true) === "course");
ok("markets, ranking and ledger are silent", ["studs", "horses", "shop", "ranking", "ledger", "nowhere"].every((s) => sceneFor(s, false) === null));

const source = readFileSync(new URL("../assets/ambience.js", import.meta.url), "utf8");
ok("it is synthesised: no audio file is fetched", !/fetch\(|new Audio\(|\.mp3|\.ogg|\.wav/.test(source));
ok("the server is allowed to serve it", readFileSync(new URL("../server/public-files.mjs", import.meta.url), "utf8").includes("'/assets/ambience.js'"));

console.log(bad ? `\n${bad} ambience case(s) failed.` : "\nambience cases passed.");
process.exit(bad ? 1 : 0);
