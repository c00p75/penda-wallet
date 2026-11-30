import { describe, expect, it } from 'vitest';
import { shouldPrefetchSpeech } from './speechPrefetch';

describe('shouldPrefetchSpeech', () => {
  it('waits for a complete sentence of useful length', () => {
    expect(shouldPrefetchSpeech('Hi there!')).toBe(false);
    expect(
      shouldPrefetchSpeech(
        "Hi there! I'm Bobo, your friendly neighborhood AI assistant right here inside Penda.",
      ),
    ).toBe(true);
  });

  it('starts once the speakable cap is hit, even mid-sentence', () => {
    expect(shouldPrefetchSpeech('x'.repeat(200))).toBe(true);
    expect(shouldPrefetchSpeech('Still going with no period yet')).toBe(false);
  });
});
