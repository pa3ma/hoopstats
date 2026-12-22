import { readFileSync, readdirSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { autoDialogs, addRoster, startGame, play, shootingFoul, playerButton, expectScore, expectPeriod } from './helpers'

const LONG_NAME = '山田太郎次郎三郎'
const LONG_OPP = '東京都立第三高等学校バスケットボール部'

test('full flow: roster, game, reload, OT, minutes, share, offline', async ({ page, context }) => {
  autoDialogs(page, ['11', '佐藤'])
  await page.goto('/')
  await expect(page).toHaveTitle('バスタッツ')
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect([manifest.name, manifest.short_name]).toEqual(['バスタッツ', 'バスタッツ'])
  await page.getByLabel('自チーム名').fill('ホープスターズ川崎')
  await addRoster(page, [['7', LONG_NAME], ['10', '鈴木一郎'], ['15', '高橋']])
  await startGame(page, LONG_OPP, ['4', '9'])

  // Q1: 山田 10/20 FG (20 pts), 鈴木 a 3P and rebounds, away points + fouls only
  await play(page, 'home', '#7', '2P○', 10)
  await play(page, 'home', '#7', '2P×', 10)
  await play(page, 'home', '#10', '3P○')
  await play(page, 'home', '#10', 'DREB', 2)
  await shootingFoul(page, 'away', '#4', '#15', ['FT○', 'FT○'])
  for (let i = 1; i <= 3; i++) {
    await page.getByRole('button', { name: '＋2 #4' }).click()
    await expectScore(page, 25, 2 * i)
    await page.waitForTimeout(500) // the same button is ignored for half a second (double tap)
  }
  await page.getByRole('button', { name: '＋3 #9' }).click()
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'F #9' }).click()
    await page.getByRole('button', { name: 'ファウル 通常' }).click()
  }
  await expectScore(page, 25, 9)

  // Review focus 1: reload keeps score, period and events
  await page.reload()
  await expectScore(page, 25, 9)
  await expectPeriod(page, 'Q1')

  await page.getByRole('button', { name: 'Q2', exact: true }).click()
  await expectPeriod(page, 'Q2')
  await play(page, 'home', '#10', '2P○', 2)
  await shootingFoul(page, 'home', '#7', '#4', ['FT○', 'FT○'])
  await expectScore(page, 29, 11) // wait for writes before reloading
  await page.reload()
  await expectPeriod(page, 'Q2')
  await expectScore(page, 29, 11)

  await page.getByRole('button', { name: 'Q3', exact: true }).click()
  await play(page, 'home', '#15', '2P○')
  await page.getByRole('button', { name: 'Q4', exact: true }).click()
  await play(page, 'away', '#9', '2P○', 2)
  await page.getByRole('button', { name: 'OT追加' }).click()
  await expectPeriod(page, 'OT1')
  await play(page, 'home', '#7', '2P○')
  await expectScore(page, 33, 15)

  // Away player added mid-game via prompt
  await page.getByRole('button', { name: '＋背番号' }).click()
  await expect(page.locator('.team-col.away').getByRole('button', { name: /^#11 佐藤/ })).toBeVisible()

  // Minutes
  await page.getByRole('button', { name: 'MIN', exact: true }).click()
  await page.getByLabel(`自 #7 ${LONG_NAME} 出場時間`).fill('32')
  await page.getByLabel('自 #10 鈴木一郎 出場時間').fill('25')
  await page.getByLabel('自 #15 高橋 出場時間').fill('18')
  await page.getByRole('button', { name: '保存' }).click()

  await page.getByRole('button', { name: '試合終了' }).click()
  await expect(page).toHaveURL(/#\/game\/.+\/result/)
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('33 - 15')
  await expect(page.getByRole('columnheader', { name: 'OT1' })).toBeVisible()

  // Share -> download fallback in chromium
  const downloads: string[] = []
  page.on('download', async (d) => {
    const path = `test-results/box-${downloads.length + 1}.png`
    downloads.push(path)
    await d.saveAs(path)
  })
  await page.getByRole('button', { name: '画像で共有' }).click()
  await expect(page.getByRole('status')).toHaveText('画像を保存しました')
  await expect.poll(() => downloads.length).toBeGreaterThan(0)

  // Offline: service worker serves the app
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText(`vs ${LONG_OPP}`)).toBeVisible()

  // The license list is available offline and names every Workbox module in the generated service worker.
  await page.getByRole('button', { name: 'オープンソースライセンス' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'オープンソースライセンス' })).toBeVisible()
  const runtime = readdirSync('dist').filter(f => /^workbox-.*\.js$/.test(f)).map(f => readFileSync(`dist/${f}`, 'utf8')).join()
  const workbox = [...new Set([...runtime.matchAll(/workbox:([a-z-]+):/g)].map(m => `workbox-${m[1]}`))]
  expect(workbox.length).toBeGreaterThan(0)
  for (const name of workbox) await expect(page.locator('.license li', { hasText: name })).toHaveCount(1)
  await page.screenshot({ path: 'test-results/licenses.png' })
  await context.setOffline(false)
})

test('live screen fits 1180x820 with 15 players per side', async ({ page }) => {
  autoDialogs(page)
  await page.goto('/')
  const home: [string, string][] = Array.from({ length: 15 }, (_, i) => [String(i + 1), `選手${i + 1}`])
  await addRoster(page, home)
  await startGame(page, '相手', Array.from({ length: 15 }, (_, i) => String(20 + i)))

  // Show the and-one / FT-pending banner so the fit check covers it.
  await play(page, 'home', '#1', '2P○')
  await page.getByRole('button', { name: '＋1（カウント）' }).click()
  await page.getByRole('button', { name: '不明' }).last().click()
  await expect(page.getByText('FT待ち: #1 選手1')).toBeVisible()

  const h = await page.evaluate(() => document.scrollingElement!.scrollHeight)
  expect(h).toBeLessThanOrEqual(820)
  const inView = async (loc: ReturnType<typeof page.locator>) => {
    const b = (await loc.boundingBox())!
    expect(b).not.toBeNull()
    expect(b.y).toBeGreaterThanOrEqual(0)
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.y + b.height).toBeLessThanOrEqual(820)
    expect(b.x + b.width).toBeLessThanOrEqual(1180)
  }
  // Simple opponent input: all 15 opponents and the 不明 row are visible at once.
  await inView(playerButton(page, 'away', '#34'))
  await inView(page.getByRole('button', { name: '＋2 不明' }))
  await page.screenshot({ path: 'test-results/live-15-simple.png' })

  await page.getByRole('button', { name: 'くわしく' }).click()
  await inView(page.locator('.team-col.home').getByRole('button', { name: /^#5 / }))
  await inView(page.locator('.bench.home').getByRole('button', { name: /^#15 / }))
  await inView(page.locator('.bench.away').getByRole('button', { name: /^#34/ }))
  await inView(page.locator('.bench.away').getByRole('button', { name: '＋背番号' }))
  await inView(page.getByRole('button', { name: '相手 後半 タイムアウト3' }))
  for (const label of ['2P○', '2P×', '3P○', '3P×', 'FT○', 'FT×', 'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TO', 'ファウル 通常', 'ファウル その他']) {
    await inView(page.getByRole('button', { name: label, exact: true }))
  }
  // Play buttons must not slide under the bench row.
  const benchTop = (await page.locator('.bench.home').boundingBox())!.y
  const pfBox = (await page.getByRole('button', { name: 'ファウル その他' }).boundingBox())!
  expect(pfBox.y + pfBox.height).toBeLessThanOrEqual(benchTop)
  await page.screenshot({ path: 'test-results/live-15.png' })
})
