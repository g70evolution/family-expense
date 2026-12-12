// ตั้งค่าแอป (ไม่มีข้อมูลลับ: Client ID ของ Google ออกแบบมาให้อยู่ฝั่งหน้าเว็บได้)
window.APP_CONFIG = {
  // URL ของ Apps Script Web App ที่ Deploy แล้ว (ลงท้ายด้วย /exec)
  API_URL: 'https://script.google.com/macros/s/AKfycbxZ_G5xrv2D_f0ltcik8vOLbgpKvcGBlUqqJ6Bxj1RlI5oESgQzvjxOaUPzM3p2e1A/exec',
  // OAuth Client ID — ใช้เฉพาะ AUTH_MODE: 'google' (โหมดลิงก์เว้นว่างได้)
  GOOGLE_CLIENT_ID: 'ใส่_CLIENT_ID.apps.googleusercontent.com',
  // 'link' = ใครมีลิงก์ลับเข้าใช้ได้ทันที (ไม่ต้องลงชื่อเข้าใช้), 'google' = เข้าสู่ระบบด้วย Google
  // ต้องตรงกับ AUTH_MODE ใน Code.gs
  AUTH_MODE: 'link',
  DEV_LOGIN: false
};
