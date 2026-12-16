import { useCallback, useEffect } from 'react'
import DevPanel from './components/DevPanel'
import { useDrivingConversation } from './driving'
import DrivingScreen from './screens/DrivingScreen'
import OnlineScreen from './screens/OnlineScreen'
import TripScreen from './screens/TripScreen'
import { AppStateProvider, useApp } from './state'

function Shell() {
  const { s } = useApp()
  // Voice arrives in Phase 5; until then speech is simulated from the demo panel.
  const speak = useCallback((_text: string) => {}, [])
  const driving = useDrivingConversation(speak)

  // Leaving driving mode clears the voice conversation.
  useEffect(() => { if (!s.moving) driving.reset() }, [s.moving]) // eslint-disable-line react-hooks/exhaustive-deps

  const screen = s.moving ? (
    <DrivingScreen view={driving.view} listening={false} speaking={false} onMic={() => {}}
      micAvailable={false} micHint="Use “Say” in demo controls (voice comes next)" />
  ) : s.screen === 'trip' ? (
    <TripScreen />
  ) : (
    <OnlineScreen onMic={() => {}} listening={false} />
  )

  // ?bare=1 shows only the phone (for screenshots).
  if (new URLSearchParams(location.search).has('bare')) return screen

  return (
    <div style={{ display: 'flex', gap: 24, padding: 24, alignItems: 'flex-start' }}>
      {screen}
      <DevPanel onSay={driving.handleUtterance} />
    </div>
  )
}

export default function App() {
  return (
    <AppStateProvider>
      <Shell />
    </AppStateProvider>
  )
}
