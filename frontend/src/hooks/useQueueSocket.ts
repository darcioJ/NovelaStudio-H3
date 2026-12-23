import { useEffect, useState } from 'react'
import { wsQueueUrl } from '../services/api'
import type { QueueSocketEvent } from '../types'

export function useQueueSocket(onEvent: (event: QueueSocketEvent) => void): boolean {
  const [wsOnline, setWsOnline] = useState(false)

  useEffect(() => {
    let socket: WebSocket | undefined
    let retryTimer = 0
    let retry = 0
    let cancelled = false

    const connect = () => {
      if (cancelled) return
      socket = new WebSocket(wsQueueUrl())
      socket.onopen = () => {
        setWsOnline(true)
        retry = 0
      }
      socket.onclose = () => {
        setWsOnline(false)
        if (!cancelled) {
          retryTimer = window.setTimeout(connect, Math.min(7000, 600 * 2 ** retry++))
        }
      }
      socket.onerror = () => socket?.close()
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as QueueSocketEvent
          if (data.status === 'conectado') return
          onEvent(data)
        } catch {
          /* ignora payload inválido */
        }
      }
    }

    connect()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
      socket?.close()
    }
  }, [onEvent])

  return wsOnline
}
