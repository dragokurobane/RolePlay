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

- ผู้ที่สมัครไว้ก่อนมีระบบล็อกอิน: ล็อกอินแล้วไปที่ คลังโปรเจค → ใส่รหัสใบสมัคร 6 ตัวเดิม
- หนึ่งบัญชีสมัครได้โปรเจคละ 1 ใบ (ลบใบเดิมในหลังบ้านถ้าจะให้สมัครใหม่)
- คำถามที่มีคำว่า "บทบาท" จะแสดงในคลังโปรเจคของผู้สมัคร
- รูป Banner ใส่ได้ที่ หลังบ้าน → โปรเจค → ข้อมูลโปรเจค

## ย้ายข้อมูลจาก Neon
ใน Neon SQL Editor รัน `select data from store where id=1;` แล้วดาวน์โหลดผลเป็น JSON
จากนั้น `/admin` → ตั้งค่า → นำเข้าข้อมูลเดิมจาก Neon

## รันในเครื่อง (Node 22+)
สร้างไฟล์ `.dev.vars` ใส่ `ADMIN_PASS=...`, `DISCORD_CLIENT_ID=...`, `DISCORD_CLIENT_SECRET=...` (เพิ่ม Redirect `http://localhost:8787/auth/discord/callback`) แล้ว `npm install && npm run dev`
