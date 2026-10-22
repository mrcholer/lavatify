import { Heart, ListMusic } from '../lib/icons';

export function HomeWelcome({ onLibrary, onQueue, queueCount }: {
  onLibrary: () => void;
  onQueue: () => void;
  queueCount: number;
}) {
  return <section className="home-welcome" aria-labelledby="home-title">
    <div className="home-intro"><div><h1 id="home-title">What are we listening to?</h1><p>Your favourites. Their discoveries. One shared queue.</p></div></div>
    <div className="home-shortcuts"><button onClick={onLibrary}><Heart /><span>Your library</span></button><button onClick={onQueue}><ListMusic /><span>Open queue</span><small>{queueCount}</small></button><span>Made for listening together.</span></div>
  </section>;
}
