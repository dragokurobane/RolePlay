# RP Recruit
เว็บรับสมัครโปรเจคโรลเพลย์ — หน้าบ้าน `/` · หลังบ้าน `/admin` · รันบน Cloudflare Workers

## Deploy จาก GitHub
1. อัปไฟล์ทั้งหมดขึ้น repo (ลบ `server.js` เก่าออก)
2. Cloudflare dashboard → Workers & Pages → Create → Import a repository → เลือก repo (ชื่อโปรเจคต้องเป็น `rp-recruit`) → Deploy
3. เข้า Worker → Settings → Variables and Secrets → เพิ่มแบบ Secret: `ADMIN_USER`, `ADMIN_PASS`, `SECRET` (สุ่มยาวๆ) — ถ้าไม่ตั้ง `ADMIN_PASS` จะเข้าหลังบ้านไม่ได้
4. เปิดจองคิว: `/admin` → โปรเจค → คิวสัมภาษณ์

## ตั้งค่าล็อกอิน Discord (ต้องทำ ไม่งั้นสมัครไม่ได้)
1. เข้า https://discord.com/developers/applications → New Application
2. เมนู OAuth2 → คัดลอก **Client ID** และ **Client Secret**
3. ในหน้าเดียวกัน ที่ Redirects ใส่ `https://<โดเมนของเว็บ>/auth/discord/callback` แล้ว Save (ต้องตรงทุกตัวอักษร)
4. Cloudflare → Worker → Settings → Variables and Secrets → เพิ่มแบบ Secret: `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`

เว็บขอสิทธิ์แค่ `identify` (ID ชื่อ รูปโปรไฟล์) ไม่ขออีเมล

- หนึ่งบัญชีสมัครได้โปรเจคละ 1 ใบ (ลบใบเดิมในหลังบ้านถ้าจะให้สมัครใหม่)
- คำถามที่มีคำว่า "บทบาท" จะแสดงในคลังโปรเจคของผู้สมัคร
- รูป Banner ใส่ได้ที่ หลังบ้าน → โปรเจค → ข้อมูลโปรเจค

## หน้าตาเว็บ
โทนมืดเป็นหลัก มีปุ่มสลับสว่าง/มืดบนแถบเมนู เริ่มต้นตามธีมของเครื่อง สีทั้งหมดอยู่ต้นไฟล์ `public/style.css`

## บอท Discord (ปุ่มสมัคร / ให้คะแนน / ตั้งห้องแจ้งเตือน)
ใช้แอปเดียวกับที่ใช้ล็อกอิน ไม่ต้องมีเครื่องรันบอทค้างไว้
1. Developer Portal → แอปของคุณ → **Bot** → Reset Token แล้วคัดลอก
2. Cloudflare → Worker → Settings → Variables and Secrets → เพิ่มแบบ Secret: `DISCORD_BOT_TOKEN` (`DISCORD_CLIENT_ID` และ `DISCORD_CLIENT_SECRET` ใช้ตัวเดียวกับระบบล็อกอิน)
3. Deploy โค้ดนี้ แล้วเข้า `/admin` → ตั้งค่า → บอท Discord → **เชื่อมเซิร์ฟเวอร์** เลือกเซิร์ฟเวอร์แล้วกดอนุญาต
   - ระบบติดตั้งคำสั่ง ตั้ง Public Key และ Interactions Endpoint URL ให้เอง (ถ้ามี URL อื่นอยู่แล้วจะไม่ทับ)
   - เชื่อมเพิ่มได้หลายเซิร์ฟเวอร์ แต่ละเซิร์ฟเวอร์ตั้ง Role ทีมงาน และเลือกโปรเจคที่ใช้ได้ (ไม่เลือก = ทุกโปรเจค)
   - ห้องแจ้งเตือนตั้งต่อโปรเจค โปรเจคหนึ่งส่งเข้าได้ห้องเดียวต่อชนิด แม้จะใช้ในหลายเซิร์ฟเวอร์
   - Redirect ใช้ตัวเดียวกับล็อกอิน (`https://โดเมนของคุณ/auth/discord/callback`) และถ้าคนกดเชื่อมไม่ใช่เจ้าของแอป ต้องเปิด Public Bot

คำสั่งในดิส
- `/panel channel:#ห้อง` ออกแบบข้อความการ์ด (หัวข้อ ข้อความ รูป ข้อความท้าย สี) ดูพรีวิวแล้วกดส่ง ต้องมีสิทธิ์ Manage Server
  - `buttons` เลือกชุดปุ่ม รับสมัคร / ทีมงาน · `user` ใส่แทน `{user}` ในข้อความ · `image` แนบรูปจากเครื่อง
  - ระบบจำข้อความล่าสุดของแต่ละชุดปุ่มไว้ (รูปที่แนบต้องแนบใหม่ทุกครั้ง)
  - บอทต้องมีสิทธิ์ Send Messages, Embed Links, Attach Files ในห้องนั้น
- หลังอัปเดตโค้ดที่เปลี่ยนคำสั่ง ให้กด “บันทึก” ที่เซิร์ฟเวอร์นั้นในหลังบ้านอีกครั้ง
- `/admin` เมนูทีมงาน: ให้คะแนน/ประกาศผล (Role ทีมงานใช้ได้) และตั้งห้องแจ้งเตือน (ต้องมี Manage Server)

ข้อความแจ้งเตือน (การ์ด) แก้และดูพรีวิวได้ที่ `/admin` → ตั้งค่า → ข้อความแจ้งเตือน ค่าเริ่มต้นอยู่ที่ `public/messages.js`

## รันในเครื่อง (Node 22+)
สร้างไฟล์ `.dev.vars` ใส่ `ADMIN_PASS=...`, `DISCORD_CLIENT_ID=...`, `DISCORD_CLIENT_SECRET=...` (เพิ่ม Redirect `http://localhost:8787/auth/discord/callback`) แล้ว `npm install && npm run dev`
