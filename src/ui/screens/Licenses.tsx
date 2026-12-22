import groups from 'virtual:licenses'
import { navigate } from '../../App'

/** Licenses of the open source software shipped with the app. */
export default function Licenses() {
  return (
    <div>
      <h1>オープンソースライセンス</h1>
      <button className="secondary" onClick={() => navigate('/')}>ホーム</button>
      <p>このアプリは、次のオープンソースソフトウェアを使用しています。</p>
      {groups.map(g => (
        <section key={g.packages[0].name} className="card license">
          <ul>
            {g.packages.map(p => <li key={p.name}><b>{p.name}</b>{` ${p.version}（${p.license}）`}</li>)}
          </ul>
          {g.notices.map(n => <pre key={n}>{n}</pre>)}
          <pre>{g.text}</pre>
        </section>
      ))}
    </div>
  )
}
