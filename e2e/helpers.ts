import { expect, type Page } from '@playwright/test'

/** Accept every confirm/alert; answer prompts from a queue. */
export function autoDialogs(page: Page, prompts: string[] = []) {
  page.on('dialog', (d) => {
    if (d.type() === 'prompt') void d.accept(prompts.shift() ?? '')
    else void d.accept()
  })
}

export async function addRoster(page: Page, players: [string, string][]) {
  await page.goto('/#/roster')
  for (const [num, name] of players) {
    await page.getByLabel('背番号').fill(num)
    await page.getByLabel('名前', { exact: true }).fill(name)
    await page.getByRole('button', { name: '追加', exact: true }).click()
    await expect(page.getByText(name, { exact: true })).toBeVisible()
  }
}

export async function startGame(page: Page, opponent: string, away: string[]) {
  await page.goto('/#/setup')
  await page.getByLabel('相手チーム名').fill(opponent)
  for (const num of away) {
    await page.getByLabel('相手の背番号').fill(num)
    await page.getByRole('button', { name: '追加', exact: true }).click()
    await expect(page.getByRole('button', { name: `#${num}を削除` })).toBeVisible()
  }
  await page.getByRole('button', { name: '試合開始' }).click()
  await expect(page).toHaveURL(/#\/game\/.+\/live/)
}

/** Select a player button (by label prefix within a side) and press a play button n times. */
export async function play(page: Page, side: 'home' | 'away', label: string, type: string, n = 1) {
  for (let i = 0; i < n; i++) {
    await playerButton(page, side, label).click()
    await page.getByRole('button', { name: type, exact: true }).click()
  }
}

/** Record a two-shot foul by `label` on `side`, then the free throws of `shooter` from the other side. */
export async function shootingFoul(page: Page, side: 'home' | 'away', label: string, shooter: string, throws: string[]) {
  await playerButton(page, side, label).click()
  await page.getByRole('button', { name: 'ファウル シュート2本' }).click()
  await expect(page.locator('.ft-banner')).toBeVisible()
  await playerButton(page, side === 'home' ? 'away' : 'home', shooter).click()
  for (const [i, t] of throws.entries()) {
    await expect(page.locator('.ft-count')).toHaveText(`${i}/2`)
    await page.getByRole('button', { name: t, exact: true }).click()
  }
  await expect(page.locator('.ft-banner')).toHaveCount(0)
}

/** Both team scores and the current period as shown on the live screen. */
export async function expectScore(page: Page, home: number, away: number) {
  await expect(page.locator('.team-score')).toHaveText([String(home), String(away)])
}
export async function expectPeriod(page: Page, label: string) {
  await expect(page.locator('.period-switch .current')).toHaveText(label)
}

/** The court player button whose label starts with `label` (e.g. "#7"). */
export function playerButton(page: Page, side: 'home' | 'away', label: string) {
  return page.locator(`.team-col.${side} .pbtn`).filter({ hasText: new RegExp(`^${label}(\\s|$|PTS)`) }).first()
}
