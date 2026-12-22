import { expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

/** Wait until the two team scores show `home` and `away`. */
export async function score(home: number, away: number): Promise<void> {
  await waitFor(() => expect([...document.querySelectorAll('.team-score')].map(e => e.textContent))
    .toEqual([String(home), String(away)]));
}
export const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
/** Pick a type in the その他 foul panel after a player was selected. */
export async function otherFoul(type: string): Promise<void> {
  click('ファウル その他');
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'ファウルの種類' })).getByRole('button', { name: type }));
}
