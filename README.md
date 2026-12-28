# 瓶瓶有期 Every Bottle Counts

記錄家裡的保養品、化妝品、洗沐用品和保健食品，一眼看出哪瓶該先用完。

## 功能

- **檯面**：最快到期的擺在最前面，瓶裡剩得越少，離到期越近。
- **抽屜**：依種類自動歸位，瓶數多了抽屜就滿了。
- **開封期限**：填開封日和開封後可用月數，會和有效日期比較，用較早的那天。
- **買前查一下**：看家裡還有幾瓶沒開、哪些說過不買了，也有回購清單。
- **到期提醒**：勾選後加進 iPhone 行事曆或 Google 日曆。
- **年度回顧**：今年用完幾瓶、沒用完就丟的有幾瓶。

## 資料與隱私

不登入也能用，紀錄只存在自己的瀏覽器裡。用 Google 帳號登入的話，會同步到自己 Google 雲端硬碟的應用程式專用資料夾，換手機也會回來。網站沒有資料庫。詳見 `privacy.html`。

## 技術

- 單一檔案的原生 HTML／CSS／JavaScript，資料存在 `localStorage`。
- 部署在 Cloudflare Workers，`worker.js` 負責 `/ics`（行事曆檔）和 `/auth/*`（Google 登入與續期）。
- Google 登入需要兩個 Secret：`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`。沒設定時不會顯示登入按鈕。**不要把它們寫進這個專案。**
- 改版時更新 `index.html` 裡的 `VER` 和 `version.txt`，開著的網頁會自動更新。

---

Made by [need to deco.](https://needtodeco.com/)
