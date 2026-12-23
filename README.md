# RP Recruit
เว็บรับสมัครโปรเจคโรลเพลย์ — หน้าบ้าน `/` · หลังบ้าน `/admin` · รันบน Cloudflare Workers

## Deploy จาก GitHub
1. อัปไฟล์ทั้งหมดขึ้น repo (ลบ `server.js` เก่าออก)
2. Cloudflare dashboard → Workers & Pages → Create → Import a repository → เลือก repo (ชื่อโปรเจคต้องเป็น `rp-recruit`) → Deploy
3. เข้า Worker → Settings → Variables and Secrets → เพิ่มแบบ Secret: `ADMIN_USER`, `ADMIN_PASS`, `SECRET` (สุ่มยาวๆ) — ถ้าไม่ตั้ง `ADMIN_PASS` จะเข้าหลังบ้านไม่ได้
4. เปิดจองคิว: `/admin` → โปรเจค → คิวสัมภาษณ์

## ย้ายข้อมูลจาก Neon
ใน Neon SQL Editor รัน `select data from store where id=1;` แล้วดาวน์โหลดผลเป็น JSON
จากนั้น `/admin` → ตั้งค่า → นำเข้าข้อมูลเดิมจาก Neon

## รันในเครื่อง (Node 22+)
สร้างไฟล์ `.dev.vars` ใส่ `ADMIN_PASS=...` แล้ว `npm install && npm run dev`
