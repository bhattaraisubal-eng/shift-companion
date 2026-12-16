import { useEffect, useRef } from 'react'
import DevPanel from './components/DevPanel'
import { useDrivingConversation } from './driving'
import DrivingScreen from './screens/DrivingScreen'
import OnlineScreen from './screens/OnlineScreen'
import TripScreen from './screens/TripScreen'
import { AppStateProvider, useApp } from './state'
import { FakeVoice } from './voice/fake'
import { useVoice } from './voice/useVoice'

// ?fakevoice=1 swaps the microphone for a scriptable fake (used by the end-to-end test).
const testVoice = new URLSearchParams(location.search).has('fakevoice') ? new FakeVoice() : undefined

function Shell() {
  const { s } = useApp()
  const voice = useVoice(testVoice)
  const driving = useDrivingConversation(voice)
  const onlineMic = useRef<() => void>(() => {})

  // Leaving driving mode stops the mic and clears the voice conversation.
  useEffect(() => { if (!s.moving) driving.reset() }, [s.moving]) // eslint-disable-line react-hooks/exhaustive-deps

  // Space bar = push to talk (when not typing in a field). Handy for the demo.
  const micRef = useRef<() => void>(() => {})
  micRef.current = s.moving ? driving.onMic : onlineMic.current
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (e.code !== 'Space' || e.repeat || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) return
      e.preventDefault()
      micRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const screen = s.moving ? (
    <DrivingScreen view={driving.view} listening={voice.listening} speaking={voice.speaking} onMic={driving.onMic}
      micAvailable={voice.canListen} micHint="Voice needs Chrome. Use “Say” in demo controls."
      interim={voice.interim} voiceError={voice.error} />
  ) : s.screen === 'trip' ? (
    <TripScreen />
  ) : (
    <OnlineScreen voice={voice} micRef={onlineMic} />
  )

  // ?bare=1 shows only the phone (for screenshots).
  if (new URLSearchParams(location.search).has('bare')) return screen

  return (
    <div style={{ display: 'flex', gap: 24, padding: 24, alignItems: 'flex-start' }}>
      {screen}
      <DevPanel onSay={driving.handleUtterance} voice={voice} />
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
