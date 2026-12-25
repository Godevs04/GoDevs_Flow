import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Opening } from '@/ui/opening';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const drawn = async () => { await fireEvent(screen.getByTestId('opening', { includeHiddenElements: true }), 'layout', {}); await pass(60); };
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

describe('the opening', () => {
  it('ends by itself in under two and a half seconds', async () => {
    const end = jest.fn();
    await render(<Opening still={false} onDrawn={jest.fn()} onEnd={end} />);
    await drawn();
    await pass(1500);
    expect(end).not.toHaveBeenCalled();
    await pass(400);
    await pass(400);
    expect(end).toHaveBeenCalled();
  });
  it('ends at once on a tap', async () => {
    const end = jest.fn();
    await render(<Opening still={false} onDrawn={jest.fn()} onEnd={end} />);
    await drawn();
    await pass(200);
    await fireEvent.press(screen.getByText('Run', { includeHiddenElements: true }));
    await pass(400);
    expect(end).toHaveBeenCalled();
  });
  it('is shorter on a phone set to less motion', async () => {
    const end = jest.fn();
    await render(<Opening still onDrawn={jest.fn()} onEnd={end} />);
    await drawn();
    await pass(750);
    await pass(350);
    expect(end).toHaveBeenCalled();
  });
  it('takes over from the picture of the phone only once it is on the screen, and never holds the app up', async () => {
    const [shown, end] = [jest.fn(), jest.fn()];
    await render(<Opening still={false} onDrawn={shown} onEnd={end} />);
    await pass(500);
    expect(shown).not.toHaveBeenCalled();
    await pass(4000);
    expect(end).toHaveBeenCalled();
  });
  it('is not read out: the app behind it is', async () => {
    await render(<Opening still={false} onDrawn={jest.fn()} onEnd={jest.fn()} />);
    expect(screen.queryByText('Manage')).toBeNull();
    expect(screen.getByText('Manage', { includeHiddenElements: true })).toBeTruthy();
  });
});
