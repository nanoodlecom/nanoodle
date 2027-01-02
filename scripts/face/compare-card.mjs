// Render the link preview from the live portraits. Run after make-comparison.mjs.
import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const folder = new URL("../../examples/face/starport-radio/compare/", import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROME, chromiumSandbox: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, offline: true });
  await page.goto(new URL("index.html", folder).href);
  assert.equal(await page.locator("#crew canvas").count(), 4);
  await page.addStyleTag({
    content: `
    body{width:1200px;max-width:none;padding:54px 74px 0;overflow:hidden;background:radial-gradient(ellipse at 15% 45%,#262644,#11152a)}
    body>:not(header,main),main>:not(h1,#crew),#copy{display:none}
    header{border:0;padding:0}
    header:after{content:"NANOODLE   /   STUDIO 5";color:#dcff82;font-weight:700;font-size:22px;letter-spacing:.12em;white-space:pre}
    .brand{font-size:25px;gap:16px}
    .brand svg{width:42px}
    h1{margin:18px 0 34px;font-size:78px;line-height:1.24}
    #crew{margin:0;gap:22px}
    #crew button{border-radius:24px;font-size:32px}
    #crew button span{padding:15px 0}
    #crew canvas{width:100%;aspect-ratio:230/193}
  `,
  });
  const cards = await page.locator("#crew").boundingBox();
  assert(cards && cards.y + cards.height < 602 && cards.width <= 1060);
  await page.screenshot({ path: fileURLToPath(new URL("crew.png", folder)) });
} finally {
  await browser.close();
}
