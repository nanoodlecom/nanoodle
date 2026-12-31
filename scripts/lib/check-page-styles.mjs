// Exercise each page layout under the deployed content policies. Disable
// scripting so the brand and navigation must render before the app starts.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { serveExamples, site } from './static-example-page.mjs';

const pages = [
  '/examples/motion/toast-flip/', '/examples/motion/moon-scout/',
  '/examples/motion/moon-scout/studio/', '/examples/motion/moon-scout/workflow/',
  '/examples/face/pip-in-orbit/', '/examples/atelier/', '/examples/iron-verdict/',
  '/examples/iron-verdict/assets/preview.html', '/apps/', '/examples/gallery/',
  '/examples/library/', '/examples/library/ranking/current/', '/guide/examples/',
  '/grimpack-v2/v2/', '/es/', '/base', '/changelog', '/legal', '/examples/library/play/clock-check/',
];

export async function checkPageStyles(browser) {
  const failures = [];
  const context = await browser.newContext({ javaScriptEnabled:false, reducedMotion:'reduce' });
  try {
    await serveExamples(context, failures);
    const page = await context.newPage();
    for (const path of pages) {
      await page.goto(site + path);
      for (const width of [1366, 320]) {
        await page.setViewportSize({ width, height:850 });
        // With site JavaScript off, Firefox does not resolve a page promise
        // awaiting document.fonts.ready. Poll the font set from the test.
        const deadline = Date.now() + 10000;
        while (await page.evaluate(() => document.fonts.status === 'loading') && Date.now() < deadline) await delay(50);
        const problems = await page.evaluate(() => {
          const html = document.documentElement;
          const home = document.querySelector('a.logo, a.gallery-brand, .nn-nav a');
          const errors = [];
          if (!home) return ['missing home link'];
          const { clientWidth, scrollWidth } = html;
          const canvas = 'rgb(11, 13, 18)';
          const body = getComputedStyle(document.body);
          if (getComputedStyle(html).backgroundColor !== canvas ||
              ![canvas, 'rgba(0, 0, 0, 0)'].includes(body.backgroundColor) ||
              body.backgroundImage !== 'none') errors.push('unexpected page background');
          if (scrollWidth > clientWidth + 1) errors.push('overflow ' + scrollWidth + ' / ' + clientWidth);
          const box = home.getBoundingClientRect();
          if (box.x < 0 || box.right > clientWidth + 1 || box.width < 20 || box.height < 40) errors.push('home link hidden or clipped');
          const wordmark = home.querySelector('span, svg[data-nano-wordmark], img:last-child');
          const size = wordmark?.getBoundingClientRect().width;
          if (!wordmark || (size && size < 96)) errors.push('undersized wordmark');
          if (!home.closest('.nn-nav')) {
            const title = getComputedStyle(document.querySelector('h1'));
            if (!body.fontFamily.includes('Manrope') || !title.fontFamily.includes('Righteous') ||
                !document.fonts.check('16px Manrope') || !document.fonts.check('24px Righteous')) errors.push('wrong typefaces');
          }
          if (home.matches('a.logo')) {
            if (!getComputedStyle(home, '::before').backgroundImage.includes('connector.svg')) errors.push('missing connector');
            if (!getComputedStyle(home.querySelector('.nano')).backgroundImage.includes('linear-gradient')) errors.push('missing wordmark');
          } else if (home.matches('.gallery-brand') && [...home.children].some(img => !img.naturalWidth)) {
            errors.push('broken logo');
          }
          // Clock Check's original light theme used dark text on a transparent button.
          const next = document.querySelector('.nn-nav ~ main #next.secondary');
          if (next && getComputedStyle(next).color !== 'rgb(238, 241, 247)') errors.push('low-contrast secondary action');
          for (const action of document.querySelectorAll('.page-action')) {
            const style = getComputedStyle(action);
            if (style.backgroundColor !== 'rgb(124, 140, 255)' || style.color !== canvas) errors.push('wrong primary action colors');
          }
          return errors;
        });
        for (const problem of problems) failures.push(`${path} (${width}px) ${problem}`);
      }
    }
    assert.deepEqual(failures, []);
    console.log(browser.browserType().name(), pages.length, 'public layouts match the brand on desktop and phone without JavaScript');
  } finally {
    await context.close();
  }
}
