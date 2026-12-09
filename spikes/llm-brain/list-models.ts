// Lists the models this OPENAI_API_KEY can use. Also the key check: exits 1 if the call fails.
const key = process.env.OPENAI_API_KEY;
if (!key) { console.error("OPENAI_API_KEY is not set"); process.exit(1); }
const res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` } });
if (!res.ok) { console.error(`Key check failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`); process.exit(1); }
const { data } = await res.json() as { data: { id: string; created: number; owned_by: string }[] };
const ids = data.map(m => m.id).sort();
console.log(`Key OK. ${ids.length} models:`);
console.log(ids.join("\n"));
