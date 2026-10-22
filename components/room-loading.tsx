export function RoomLoading({ phase = 'activity' }: { phase?: 'discord' | 'activity' }) {
  return <main className="room-loading" aria-busy="true" aria-label="Loading Lavatify">
    <div className="loading-panel">
      <div className="loading-brand">Lavatify<span aria-hidden="true">♪</span></div>
      <div className="loading-wave" aria-hidden="true"><span/><span/><span/><span/><span/></div>
      <div role="status" aria-live="polite"><h1>Opening your room</h1><p>{phase === 'discord' ? 'Connecting to Discord for your shared listening session.' : 'Getting your music and shared queue ready.'}</p></div>
    </div>
  </main>;
}
