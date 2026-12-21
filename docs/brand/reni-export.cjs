// Export each Reni pose (an <svg class="pose" id=...>) as a transparent PNG at its own size.
const path = require('node:path')
const puppeteer = require('/Users/cyber/kova/film/node_modules/puppeteer-core')
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: 'new',
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1100, height: 1100, deviceScaleFactor: 1 })
  await page.goto(`file://${path.resolve(__dirname, 'reni.html')}`, { waitUntil: 'networkidle0' })
  await new Promise((r) => setTimeout(r, 500))
  const ids = await page.$$eval('svg.pose', (els) => els.map((e) => e.id))
  for (const id of ids) {
    const el = await page.$(`#${id}`)
    await el.screenshot({ path: path.join(__dirname, 'out', `reni-${id}.png`), omitBackground: true })
  }
  // The quiet Reni: only the key pose, for Home's vault card.
  await page.goto(`file://${path.resolve(__dirname, 'reni.html')}?quiet`, { waitUntil: 'networkidle0' })
  await new Promise((r) => setTimeout(r, 500))
  const quiet = await page.$('#key')
  await quiet.screenshot({ path: path.join(__dirname, 'out', 'reni-key-quiet.png'), omitBackground: true })
  console.log(ids.join(' '), 'key-quiet')
  await browser.close()
})()
