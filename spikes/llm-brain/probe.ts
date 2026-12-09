// One small strict-JSON call per candidate, cheapest first: does it accept json_schema and return valid JSON?
import { chat } from "./openai.ts";
const schema = { name: "probe", schema: { type: "object", additionalProperties: false, required: ["pond", "yes"], properties: { pond: { type: ["integer", "null"] }, yes: { type: "boolean" } } } };
for (const model of process.argv.slice(2)) {
  try {
    const r = await chat(model, [{ role: "user", content: "రెండో చెరువు. అవును. Return pond number and whether this is a yes." }], { schema });
    const parsed = JSON.parse(r.text);
    console.log(`${model}: OK ${JSON.stringify(parsed)} ${Math.round(r.ms)}ms tokens in=${r.usage.prompt} out=${r.usage.completion} (reasoning ${r.usage.reasoning})`);
  } catch (e) { console.log(`${model}: FAIL ${(e as Error).message}`); }
}
