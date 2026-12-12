// Supabase 公開連線設定（部署至 GitHub Pages 時，請填入您的專案資料）
// 注意：只能填寫公開的 Anon / Publishable Key，絕對不可填入 service_role 密鑰！
window.APP_CONFIG = {
  SUPABASE_URL: "https://nwycynokyfkuhboyisdi.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_SWF9se1_NZUFw9Hwf6igig_ezV8jG9s",
  DEFAULT_ROOM: "shodo-101",
  // 教師密碼之 SHA-256 雜湊值（避免在公開前端碼直接暴露明文密碼；目前對應預設密碼 1212）
  TEACHER_PIN_HASH: "03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4"
};
