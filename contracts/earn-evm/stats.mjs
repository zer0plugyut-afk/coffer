import { readVaultStats } from "./earn.mjs";
console.log(JSON.stringify(await readVaultStats(), null, 2));
