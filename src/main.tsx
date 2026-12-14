import { Component, StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { recordBrowserEvent, startBrowserEvents } from './browserEvents'
import { StorefrontFallback } from './ServiceNotice'

class StorefrontBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { recordBrowserEvent('RUNTIME_ERROR', 'ROOT') }
  render() { return this.state.failed ? <StorefrontFallback/> : this.props.children }
}

startBrowserEvents()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StorefrontBoundary><App/></StorefrontBoundary>
  </StrictMode>,
)
