import { describe, it, expect, vi, afterEach } from 'vitest';
import { shareImages } from '../../src/share/share';

const files = [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.png', { type: 'image/png' })];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('shareImages', () => {
  it('shares when canShare is true', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { canShare: () => true, share });
    expect(await shareImages(files)).toBe('shared');
    expect(share).toHaveBeenCalledWith({ files });
  });

  it('returns cancelled on AbortError', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('x', 'AbortError'));
    vi.stubGlobal('navigator', { canShare: () => true, share });
    expect(await shareImages(files)).toBe('cancelled');
  });

  it('rethrows other share errors', async () => {
    const share = vi.fn().mockRejectedValue(new Error('boom'));
    vi.stubGlobal('navigator', { canShare: () => true, share });
    await expect(shareImages(files)).rejects.toThrow('boom');
  });

  it('falls back to download when canShare missing', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {});
    const create = vi.fn().mockReturnValue('blob:x');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: create, revokeObjectURL: revoke }));
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    expect(await shareImages(files)).toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(2);
    expect(names).toEqual(['a.png', 'b.png']);
    expect(create).toHaveBeenCalledTimes(2);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revoke).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });

  it('falls back to download when canShare returns false', async () => {
    vi.stubGlobal('navigator', { canShare: () => false, share: vi.fn() });
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => 'blob:y', revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(await shareImages(files)).toBe('downloaded');
  });
});
