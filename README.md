# 日本書道表演｜互動學習與課堂討論平台

結合《日本書道表演教學指南》與《高中生填充學習單》的純靜態互動網站，可直接部署於 **GitHub Pages**，並以 **Supabase** 作為免登入課堂討論版後端（支援即時同步、圖片上傳、QR Code 掃碼加入與教師置頂／鎖定管理）。

---

## 目錄結構

```text
.
├── docs/                                # GitHub Pages 靜態網站根目錄
│   ├── index.html                       # 主頁面（討論版 / 教材導覽 / 隨堂練習）
│   ├── styles.css                       # 宣紙白 × 墨黑 × 朱印紅響應式樣式
│   ├── app.js                           # 討論版 CRUD、Realtime、QR Code、教師模式
│   ├── lessons-data.js                  # 教材章節與 14 題填充練習題庫
│   └── config.js                        # Supabase 公開連線設定（Url + Anon Key）
├── supabase/
│   └── schema.sql                       # 資料表、Trigger、RLS、Realtime 與 Storage 建表腳本
├── .github/workflows/deploy-pages.yml   # GitHub Pages 自動部署工作流程
├── AGENTS.md                            # 專案執行規範
├── 日本書道表演教學指南.md              # 原始教材
├── 日本書道表演_高中生填充學習單.md     # 原始學習單（另附 PDF / DOCX）
```

---

## 快速設定步驟

### 1. 設定 Supabase 後端
1. 登入您的 [Supabase Dashboard](https://supabase.com/dashboard/) 並開啟專案。
2. 前往左側選單 **SQL Editor** $\rightarrow$ **New query**。
3. 完整複製 [supabase/schema.sql](supabase/schema.sql) 內容並點擊 **Run** 執行。
   - 這會建立 `posts`、`replies`、`post_votes` 三張資料表、計數 Trigger、RLS 政策、Realtime 同步以及 `discussion-images` 圖片上傳 Bucket。
4. 前往 **Project Settings $\rightarrow$ API**，複製：
   - **Project URL**（例如 `https://xxxx.supabase.co`）
   - **anon / public key**（**切勿**使用 `service_role` key）

### 2. 填入前端連線設定
開啟 [docs/config.js](docs/config.js)，將您的公開連線資訊填入：

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://您的專案代碼.supabase.co",
  SUPABASE_ANON_KEY: "您的公開_ANON_KEY",
  DEFAULT_ROOM: "shodo-101",
  TEACHER_PIN: "1212" // 可依需求自行修改教師模式密碼
};
```

> 若尚未修改 `docs/config.js`，網頁會自動以「本機示範模式」運作，您也可直接點擊網頁右上角的 **「連線設定」** 輸入 URL 與 Key 進行即時測試。

### 3. 部署至 GitHub Pages
1. 將專案推送至 GitHub Repository（`main` 分支）。
2. 在 GitHub Repo 頁面進入 **Settings $\rightarrow$ Pages**：
   - Source 選擇 **GitHub Actions**（會自動觸發 `.github/workflows/deploy-pages.yml`），或選擇 **Deploy from a branch** 並指定 `main` 分支的 `/docs` 資料夾。
3. 部署完成後開啟 GitHub Pages 網址，點擊頂部 **「📱 掃描加入」** 即可讓全班同學用手機掃描 QR Code 直接加入討論！
