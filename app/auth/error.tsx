export default function AuthError({ error, reset }: { readonly error: Error; readonly reset: () => void }) {
  return <main role="alert" className="auth-page"><div className="auth-card"><p className="overline">Lavatify</p><h1>Couldn’t connect to Discord.</h1><p>{error.message}</p><button className="primary-button" type="button" onClick={reset}>Try Discord again</button><small>Open this Activity from your server voice channel.</small></div></main>;
}
