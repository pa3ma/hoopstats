import { test, expect } from '@playwright/test'
import { autoDialogs, addRoster, startGame, play, shootingFoul } from './helpers'

const LONG_NAME = '山田太郎次郎三郎'
const LONG_OPP = '東京都立第三高等学校バスケットボール部'

test('full flow: roster, game, reload, OT, minutes, share, offline', async ({ page, context }) => {
  autoDialogs(page, ['11', '佐藤'])
  await page.goto('/')
  await page.getByLabel('自チーム名').fill('ホープスターズ川崎')
  await addRoster(page, [['7', LONG_NAME], ['10', '鈴木一郎'], ['15', '高橋']])
  await startGame(page, LONG_OPP, ['4', '9'])

  // Q1: 山田 10/20 FG (20 pts), 鈴木 a 3P and rebounds, away points + fouls only
  await play(page, 'home', '#7', '2P○', 10)
  await play(page, 'home', '#7', '2P×', 10)
  await play(page, 'home', '#10', '3P○')
  await play(page, 'home', '#10', 'DREB', 2)
  await shootingFoul(page, 'away', '#4')
  await play(page, 'home', '#15', 'FT○', 2)
  await page.getByRole('button', { name: 'FT終了' }).click() // two of up to three taken
  await expect(page.locator('.ft-banner')).toHaveCount(0)
  await play(page, 'away', '#4', '2P○', 3)
  await play(page, 'away', '#9', '3P○')
  await play(page, 'away', '#9', 'PF', 2)
  await expect(page.locator('.live-score')).toHaveText('25 - 9')

  // Review focus 1: reload keeps score, period and events
  await page.reload()
  await expect(page.locator('.live-score')).toHaveText('25 - 9')
  await expect(page.locator('.live-period')).toHaveText('Q1')

  await page.getByRole('button', { name: 'Q2', exact: true }).click()
  await expect(page.locator('.live-period')).toHaveText('Q2')
  await play(page, 'home', '#10', '2P○', 2)
  await shootingFoul(page, 'home', '#7')
  await play(page, 'away', '#4', 'FT○', 2)
  await page.getByRole('button', { name: 'FT終了' }).click() // two of up to three taken
  await expect(page.locator('.ft-banner')).toHaveCount(0)
  await expect(page.locator('.live-score')).toHaveText('29 - 11') // wait for writes before reloading
  await page.reload()
  await expect(page.locator('.live-period')).toHaveText('Q2')
  await expect(page.locator('.live-score')).toHaveText('29 - 11')

  await page.getByRole('button', { name: 'Q3', exact: true }).click()
  await play(page, 'home', '#15', '2P○')
  await page.getByRole('button', { name: 'Q4', exact: true }).click()
  await play(page, 'away', '#9', '2P○', 2)
  await page.getByRole('button', { name: 'OT追加' }).click()
  await expect(page.locator('.live-period')).toHaveText('OT1')
  await play(page, 'home', '#7', '2P○')
  await expect(page.locator('.live-score')).toHaveText('33 - 15')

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
  await inView(page.locator('.team-col.home').getByRole('button', { name: /^#5 / }))
  await inView(page.locator('.bench.home').getByRole('button', { name: /^#15 / }))
  await inView(page.locator('.bench.away').getByRole('button', { name: /^#34/ }))
  await inView(page.locator('.bench.away').getByRole('button', { name: '＋背番号' }))
  await inView(page.getByRole('button', { name: '相手 後半 タイムアウト3' }))
  for (const label of ['2P○', '2P×', '3P○', '3P×', 'FT○', 'FT×', 'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TO', 'PF']) {
    await inView(page.getByRole('button', { name: label, exact: true }))
  }
  // Play buttons must not slide under the bench row.
  const benchTop = (await page.locator('.bench.home').boundingBox())!.y
  const pfBox = (await page.getByRole('button', { name: 'PF', exact: true }).boundingBox())!
  expect(pfBox.y + pfBox.height).toBeLessThanOrEqual(benchTop)
  await page.screenshot({ path: 'test-results/live-15.png' })
})
