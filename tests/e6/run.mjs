import { freshSchema, isolatedPostgres, testFile } from "./fixture.mjs";

const files = ["seed.sql", "constraints.sql", "guest.sql", "permissions.sql", "documents.sql", "reload.sql"];
const checks = files.map(file => `\\echo Testing ${file}\n${testFile(file)}\n`);
const output = isolatedPostgres([freshSchema, ...checks].join("\n"));
console.log(output.replace(/\n+/g, "\n"));
console.log("E6 finished");
