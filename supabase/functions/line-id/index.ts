// บอกรหัสกลุ่มไลน์: เชิญบอทเข้ากลุ่มแล้วพิมพ์ ไอดี บอทจะตอบรหัสที่ใช้ใส่ช่อง LINE_TARGET_ID
Deno.serve(async (req) => {
  try {
    const token = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
    const { events = [] } = await req.json();
    for (const e of token ? events.slice(0, 5) : []) {
      if (e?.type !== "message" || !/^(ไอดี|id)$/i.test(String(e.message?.text ?? "").trim())) continue;
      const id = e.source?.groupId ?? e.source?.roomId ?? e.source?.userId;
      await fetch("https://api.line.me/v2/bot/message/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ replyToken: String(e.replyToken), messages: [{ type: "text", text: `LINE_TARGET_ID\n${id}` }] }),
      });
    }
  } catch { /* ไม่ใช่ข้อความจากไลน์ */ }
  return new Response("ok");
});
