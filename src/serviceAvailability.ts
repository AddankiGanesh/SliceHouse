import { useCallback, useEffect, useRef, useState } from 'react'

type ServiceState = { state: 'ready' | 'offline' | 'unavailable' | 'maintenance'; startsAt?: string | null; resumesAt?: string | null }
const serviceIssue = 'slice-house-service-issue'

export function noteServiceIssue() {
  window.dispatchEvent(new Event(serviceIssue))
}

export function useServiceAvailability() {
  const [service, setService] = useState<ServiceState>({ state: navigator.onLine ? 'ready' : 'offline' })
  const [checking, setChecking] = useState(false)
  const inFlight = useRef<AbortController>(null)

  const check = useCallback(async () => {
    if (!navigator.onLine) {
      setService({ state: 'offline' })
      return
    }
    if (inFlight.current) return
    const controller = new AbortController()
    inFlight.current = controller
    setChecking(true)
    const timeout = window.setTimeout(() => controller.abort(), 6000)
    try {
      const response = await fetch('/api/service-status', { cache: 'no-store', signal: controller.signal })
      const status = await response.json()
      if (inFlight.current !== controller) return
      if (response.ok && status?.state === 'ready') setService({ state: 'ready', startsAt: status.startsAt })
      else if (status?.state === 'maintenance') {
        const resumesAt = typeof status.resumesAt === 'string' && Date.parse(status.resumesAt) > Date.now() ? status.resumesAt : null
        setService({ state: 'maintenance', resumesAt })
      }
      else setService({ state: 'unavailable' })
    } catch {
      if (inFlight.current === controller) setService({ state: navigator.onLine ? 'unavailable' : 'offline' })
    } finally {
      window.clearTimeout(timeout)
      if (inFlight.current === controller) {
        inFlight.current = null
        setChecking(false)
      }
    }
  }, [])

  useEffect(() => {
    function offline() {
      inFlight.current?.abort()
      inFlight.current = null
      setChecking(false)
      setService({ state: 'offline' })
    }
    window.addEventListener('online', check)
    window.addEventListener('offline', offline)
    window.addEventListener(serviceIssue, check)
    const initialCheck = window.setTimeout(() => void check(), 0)
    return () => {
      window.clearTimeout(initialCheck)
      inFlight.current?.abort()
      inFlight.current = null
      window.removeEventListener('online', check)
      window.removeEventListener('offline', offline)
      window.removeEventListener(serviceIssue, check)
    }
  }, [check])

  useEffect(() => {
    if (service.state !== 'unavailable' && service.state !== 'maintenance' && !service.startsAt) return
    const timer = window.setInterval(() => { if (!document.hidden) void check() }, 30_000)
    return () => window.clearInterval(timer)
  }, [check, service.state, service.startsAt])

  return { service, checking, check }
}

export type ServiceAvailability = ReturnType<typeof useServiceAvailability>
