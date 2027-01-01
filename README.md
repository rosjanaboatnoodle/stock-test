# ระบบเช็คสต็อกบนมือถือ

พนักงานเช็คสต็อกผ่านมือถือ ข้อมูลเก็บในบัญชีของร้านคุณเอง

## สิ่งที่ต้องมี

- บัญชี [GitHub](https://github.com/signup) ฟรี
- บัญชี [Supabase](https://supabase.com/dashboard) ฟรี ใช้เก็บข้อมูล (สมัครแล้วสร้าง Organization แบบ Free ให้เสร็จ ถึงหน้า Create a new project ให้กด Cancel ตัวติดตั้งจะสร้างให้เอง)
- [Gemini API key](https://aistudio.google.com/apikey) ไม่บังคับ ใช้นำเข้ารายการจากไฟล์และแปลภาษา

## ติดตั้ง

**1. คัดลอกชุดนี้ไปเป็นของคุณ**
กด **Use this template > Create a new repository** ตั้งชื่อ เลือก **Public** แล้วกดสร้าง

**2. เปิดหน้าเว็บ**
ในโปรเจกต์ของคุณ ไปที่ **Settings > Pages** ตรง Source เลือก **GitHub Actions**

**3. ใส่รหัส**
ไปที่ **Settings > Secrets and variables > Actions** กด **New repository secret** ใส่ทีละตัว

| Name | เอามาจากไหน |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens) กด Generate new token แล้วกดลิงก์ **Create legacy token** ตั้งชื่ออะไรก็ได้ กด Generate token กด Copy คัดลอกรหัส `sbp_...` แล้วติ๊กช่อง I have copied the key ก่อนกด Done |
| `GEMINI_API_KEY` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (ไม่บังคับ) |

รหัสนี้คุมบัญชี Supabase ได้ทั้งบัญชี ติดตั้งเสร็จแล้วลบทิ้งได้ แต่ถ้าจะเพิ่มแปลภาษาหรือไลน์ ให้ทำให้เสร็จก่อนค่อยลบ

ใส่รหัสในหน้านี้เท่านั้น อย่าใส่ในไฟล์ และอย่าส่งให้ใคร

**4. กดติดตั้ง**
ไปที่แท็บ **Actions > ติดตั้ง > Run workflow** รอจนขึ้นเครื่องหมายถูกสีเขียว

**5. เปิดใช้**
กดเข้าไปในรายการที่เสร็จ จะเห็นลิงก์หน้าเว็บ เปิดแล้ว**ตั้งชื่อสาขาและรหัสผ่านทันที** คนแรกที่ตั้งจะเป็นแอดมิน จากนั้นเข้าหน้าแอดมินเพื่อเพิ่มหรือนำเข้ารายการสินค้า

## อยากให้แจ้งเตือนเข้าไลน์

มีหน้าสอนทีละขั้นที่ [rosjana-web.web.app/stock.html](https://rosjana-web.web.app/stock.html)

1. สร้าง LINE OA ที่ [account.line.biz](https://account.line.biz) เปิด Messaging API แล้วสร้าง **Channel access token**
2. ใส่ Secret ชื่อ `LINE_CHANNEL_ACCESS_TOKEN` แล้วกดติดตั้งซ้ำ
3. เปิดรายการติดตั้งที่เสร็จ คัดลอก **Webhook URL** ไปใส่ใน LINE Developers แล้วเปิด Use webhook
4. เปิดให้บอทเข้ากลุ่มได้ เชิญเข้ากลุ่ม แล้วพิมพ์ในกลุ่มว่า `ไอดี`
5. เอารหัสที่บอทตอบไปใส่ Secret ชื่อ `LINE_TARGET_ID` แล้วกดติดตั้งซ้ำ

## ถ้าติดตั้งไม่ผ่าน

กดเข้าไปในรายการที่เป็นกากบาทสีแดง จะมีข้อความบอกว่าต้องแก้ตรงไหน แก้แล้วกดติดตั้งซ้ำได้ ข้อมูลเดิมไม่หาย
