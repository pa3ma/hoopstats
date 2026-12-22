import { useEffect, useState } from 'react'
import Home from './ui/screens/Home'
import Roster from './ui/screens/Roster'
import GameSetup from './ui/screens/GameSetup'
import LiveInput from './ui/screens/LiveInput'
import GameResult from './ui/screens/GameResult'
import Averages from './ui/screens/Averages'
import Licenses from './ui/screens/Licenses'

/** Navigate by setting the hash, e.g. navigate('/setup') -> '#/setup'. */
export function navigate(path: string): void {
  window.location.hash = path
}

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    onChange()
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

export default function App() {
  const hash = useHash()
  const path = hash.replace(/^#/, '') || '/'
  let screen
  if (path === '/roster') screen = <Roster />
  else if (path === '/setup') screen = <GameSetup />
  else if (/^\/game\/[^/]+\/live$/.test(path)) screen = <LiveInput gameId={path.split('/')[2]} />
  else if (/^\/game\/[^/]+\/result$/.test(path)) screen = <GameResult gameId={path.split('/')[2]} />
  else if (path === '/averages') screen = <Averages />
  else if (path === '/licenses') screen = <Licenses />
  else screen = <Home />
  return <main className="app">{screen}</main>
}
