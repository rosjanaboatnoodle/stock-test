// ตัวติดตั้ง: สร้างฐานข้อมูล นำระบบหลังบ้านขึ้น และสร้าง app/config.js
// ใช้กับโปรเจกต์ Supabase ชื่อ stock-check-app ที่สร้างเองเท่านั้น ไม่แตะโปรเจกต์อื่นในบัญชี
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const NAME = "stock-check-app", REGION = "ap-southeast-1";
const API = process.env.SUPABASE_API_BASE || "https://api.supabase.com";
const env = (k) => (process.env[k] || "").trim();
const TOKEN = env("SUPABASE_ACCESS_TOKEN"), WAIT = Number(process.env.WAIT_MS || 10000);
const file = (p) => new URL("../" + p, import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Stop extends Error {}

async function api(method, path, body) {
  const form = body instanceof FormData;
  const r = await fetch(API + path, { method, body: form ? body : body === undefined ? undefined : JSON.stringify(body), headers: { Authorization: "Bearer " + TOKEN, ...(form || body === undefined ? {} : { "Content-Type": "application/json" }) } });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  if (r.status === 401) throw new Stop("SUPABASE_ACCESS_TOKEN ไม่ถูกต้องหรือหมดอายุ สร้างใหม่ที่ supabase.com/dashboard/account/tokens แล้วใส่ใน Secrets อีกครั้ง");
  if (!r.ok) { const e = new Error(`${method} ${path.replace(/projects\/\w+/, "projects/…")} ตอบ ${r.status}: ${(data && data.message) || text}`.slice(0, 400)); e.status = r.status; throw e; }
  return data;
}
async function retry(fn, times = 12) {
  for (let i = 1; ; i++) { try { return await fn(); } catch (e) { if (e instanceof Stop || i >= times || (e.status >= 400 && e.status < 500 && ![404, 408, 409, 429].includes(e.status))) throw e; await sleep(WAIT); } }
}

async function findOrCreate() {
  const found = (await api("GET", "/v1/projects")).filter((p) => p.name === NAME);
  if (found.length > 1) throw new Stop(`มีโปรเจกต์ชื่อ ${NAME} มากกว่า 1 อันในบัญชีนี้ ลบอันที่ไม่ใช้ก่อน`);
  if (found.length) { console.log("พบระบบที่เคยติดตั้งแล้ว จะอัปเดตให้ ข้อมูลเดิมอยู่ครบ"); return found[0].ref || found[0].id; }
  const orgs = await api("GET", "/v1/organizations");
  if (!orgs.length) throw new Stop("ยังไม่มี Organization ใน Supabase เข้า supabase.com/dashboard แล้วกดสร้างก่อน 1 อัน");
  if (orgs.length > 1) console.log(`มีหลาย Organization จะใช้ "${orgs[0].name}"`);
  console.log("กำลังสร้างฐานข้อมูลใหม่ รอ 2-3 นาที");
  try {
    const p = await api("POST", "/v1/projects", { name: NAME, organization_slug: orgs[0].slug || orgs[0].id, region: REGION, db_pass: randomBytes(24).toString("base64url") });
    return p.ref || p.id;
  } catch (e) {
    if (/limit|maximum/i.test(e.message)) throw new Stop("บัญชี Supabase แบบฟรีสร้างโปรเจกต์ครบจำนวนแล้ว สมัคร Supabase ใหม่ด้วยอีเมลอื่น สร้างรหัสจากบัญชีนั้น แล้วใส่ใน Secrets แทนของเดิม (อย่าลบโปรเจกต์ที่ยังใช้งานอยู่)");
    throw e;
  }
}
async function waitReady(ref) {
  for (let i = 0; i < 60; i++) {
    const p = await retry(() => api("GET", "/v1/projects/" + ref));
    if (p.status === "ACTIVE_HEALTHY") return;
    if (/INACTIVE|PAUS/.test(p.status)) throw new Stop(`โปรเจกต์ ${NAME} ถูกพักไว้ เข้า supabase.com/dashboard กด Restore แล้วลองใหม่`);
    await sleep(WAIT);
  }
  throw new Stop("ฐานข้อมูลยังไม่พร้อม รออีก 5 นาทีแล้วกดติดตั้งใหม่");
}
const sql = (ref, query) => api("POST", `/v1/projects/${ref}/database/query`, { query });

async function setupDatabase(ref) {
  const [t] = await retry(() => sql(ref, "select to_regclass('public.app_settings') is not null as has, (select count(*)::int from pg_tables where schemaname = 'public') as n"));
  if (t.has) {
    const mark = await sql(ref, "select value from public.app_settings where key = 'stock_kit'");
    if (mark.length) return console.log("ฐานข้อมูลมีตารางครบแล้ว ไม่แตะข้อมูลเดิม");
  }
  if (t.n > 0) throw new Stop(`โปรเจกต์ ${NAME} มีข้อมูลอื่นอยู่ หยุดไว้ก่อนเพื่อไม่ให้ทับ`);
  await sql(ref, readFileSync(file("supabase/setup.sql"), "utf8"));
  console.log("สร้างตารางเรียบร้อย");
}
async function deploy(ref, slug) {
  const f = new FormData();
  f.append("file", new Blob([readFileSync(file(`supabase/functions/${slug}/index.ts`))], { type: "application/typescript" }), "index.ts");
  f.append("metadata", JSON.stringify({ entrypoint_path: "index.ts", name: slug, verify_jwt: false })); // ตรวจสิทธิ์ด้วยรหัสผ่านและบัตรผ่านในตัวฟังก์ชันเอง
  await retry(() => api("POST", `/v1/projects/${ref}/functions/deploy?slug=${slug}`, f), 4);
  console.log("นำขึ้นแล้ว:", slug);
}

async function main() {
  if (!TOKEN) throw new Stop("ยังไม่ได้ใส่ SUPABASE_ACCESS_TOKEN ไปที่ Settings > Secrets and variables > Actions แล้วกด New repository secret");
  const ref = await findOrCreate();
  await waitReady(ref);
  await setupDatabase(ref);
  const keys = ["GEMINI_API_KEY", "LINE_CHANNEL_ACCESS_TOKEN", "LINE_TARGET_ID"].filter(env);
  if (keys.length) await retry(() => api("POST", `/v1/projects/${ref}/secrets`, keys.map((name) => ({ name, value: env(name) }))), 4);
  await deploy(ref, "api"); await deploy(ref, "line-id");
  const base = (process.env.FUNCTIONS_BASE || `https://${ref}.supabase.co/functions/v1`);
  await retry(async () => { const r = await fetch(base + "/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"action":"hasBranches"}' }); const j = await r.json().catch(() => ({})); if (!j.ok) { const e = new Error("ระบบหลังบ้านยังไม่ตอบ (" + r.status + ")"); e.status = 503; throw e; } });
  writeFileSync(file("app/config.js"), `window.STOCK_API = ${JSON.stringify(base + "/api")};\n`);
  const off = [["GEMINI_API_KEY", "นำเข้ารายการจากไฟล์ แปลภาษา และอ่านออกเสียง"], ["LINE_CHANNEL_ACCESS_TOKEN", "แจ้งเตือนเข้าไลน์"], ["LINE_TARGET_ID", "แจ้งเตือนเข้าไลน์"]].filter(([k]) => !env(k));
  const md = ["## ระบบหลังบ้านพร้อมแล้ว", "", "ลิงก์หน้าเว็บอยู่ในกล่อง **ติดตั้ง** ด้านบน เปิดแล้วตั้งรหัสผ่านทันที", ...(off.length ? ["", "ยังไม่ได้ใส่ (ใส่ทีหลังแล้วกดติดตั้งซ้ำได้)", ...off.map(([k, d]) => `- \`${k}\` ${d}`)] : []), ...(env("LINE_CHANNEL_ACCESS_TOKEN") && !env("LINE_TARGET_ID") ? ["", "Webhook URL สำหรับหารหัสกลุ่มไลน์", "```", base + "/line-id", "```"] : [])].join("\n");
  console.log(md); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
}
main().catch((e) => { console.log("::error title=ติดตั้งไม่สำเร็จ::" + e.message.replace(/\r?\n/g, " ")); process.exit(1); });
