const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.createContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto("http://localhost:8000/home.html");
  
  // ページ全体のスクリーンショット
  await page.screenshot({ path: "C:\\Users\\arai3384\\Downloads\\school.support\\mobile-view.png", fullPage: true });
  console.log("Mobile screenshot saved to mobile-view.png");
  
  // スクロール必要かどうかをチェック
  const scrollHeight = await page.evaluate(() => document.body.scrollHeight);
  const viewportHeight = 844;
  console.log(`Page height: ${scrollHeight}px, Viewport: ${viewportHeight}px`);
  console.log(`Scroll needed: ${scrollHeight > viewportHeight}`);
  
  await browser.close();
})();
