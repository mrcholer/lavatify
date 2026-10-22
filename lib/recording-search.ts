import type { LavalinkResponse, Track } from 'shoukaku';

export const recordingSources = ['ytmsearch', 'ytsearch', 'scsearch'] as const;

// Retry read-only searches, never voice controls or playback requests. A proxy
// returning HTML can become `undefined` in Shoukaku; that is not an empty search.
export async function searchRecordings(
  resolve: (identifier: string) => Promise<LavalinkResponse | undefined>,
  identifier: string,
  wait: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms)),
  retryNeeded: () => boolean = () => true,
): Promise<Track[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await resolve(identifier);
      if (!result) throw new Error('The music node returned an unreadable search response.');
      if (result.loadType === 'error') throw new Error(result.data.message || 'The music source rejected its search.');
      if (result.loadType === 'search') return result.data;
      if (result.loadType === 'track') return [result.data];
      if (result.loadType === 'empty') return [];
      throw new Error('The music node returned an unexpected search response.');
    } catch (error) {
      const status = (error as { status?: number })?.status;
      // Invalid credentials/configuration need repair, not repeated requests.
      if (attempt >= 2 || !retryNeeded() || (status && status >= 400 && status < 500 && status !== 408 && status !== 429)) throw error;
      await wait(attempt === 0 ? 350 : 1000);
      if (!retryNeeded()) throw error;
    }
  }
}
