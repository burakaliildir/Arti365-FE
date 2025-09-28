import { useCallback, useEffect, useRef, useState } from 'react'
import * as signalR from '@microsoft/signalr'
import './App.css'

const API_HOST = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '')
const API_KEY = import.meta.env.VITE_ARTI365_BASIC_AUTH_API_KEY ?? ''
const API_BASE_URL = `${API_HOST}/api/jobs`
const JOBS_HUB_URL = `${API_HOST}/hubs/jobs`

function App() {
  const [title, setTitle] = useState('')
  const [jobId, setJobId] = useState('')
  const [status, setStatus] = useState('')
  const [jobDetails, setJobDetails] = useState(null)
  const [resultMessage, setResultMessage] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const connectionRef = useRef(null)
  const reconnectAttemptsRef = useRef(0)
  const pollTimeoutRef = useRef(null)
  const isPollingRef = useRef(false)
  const statusRef = useRef('')

  const stopPolling = useCallback(() => {
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current)
      pollTimeoutRef.current = null
    }

    isPollingRef.current = false
  }, [])

  const stopConnection = useCallback(() => {
    const connection = connectionRef.current
    if (connection) {
      connection.stop().catch(() => {})
      connectionRef.current = null
    }
  }, [])

  useEffect(() => () => {
    stopConnection()
    stopPolling()
  }, [stopConnection, stopPolling])

  const applyJobUpdate = useCallback(
    (payload) => {
      if (!payload) {
        return
      }

      const payloadId =
        (typeof payload.id === 'string' && payload.id) ||
        (typeof payload.jobId === 'string' && payload.jobId) ||
        ''

      if (payloadId && payloadId !== jobId) {
        return
      }

      setJobDetails((previousDetails) => ({
        ...(previousDetails ?? {}),
        ...payload,
        ...(payloadId ? { id: payloadId } : {}),
      }))

      const hasStatusUpdate = typeof payload.status === 'string'
      const normalizedStatus = hasStatusUpdate ? payload.status.toLowerCase() : ''
      const resolvedStatus = hasStatusUpdate ? normalizedStatus : statusRef.current

      if (hasStatusUpdate) {
        statusRef.current = normalizedStatus
        setStatus(normalizedStatus)
      }

      if (resolvedStatus === 'done') {
        setResultMessage('İş başarıyla tamamlandı!')
        setError('')
        stopConnection()
        stopPolling()
      } else if (resolvedStatus === 'failed') {
        setError('İş başarısız oldu. Lütfen tekrar deneyin.')
        setResultMessage('')
        stopConnection()
        stopPolling()
      } else if (resolvedStatus === 'processing') {
        setResultMessage('İş işleniyor...')
        setError('')
      } else if (resolvedStatus) {
        setResultMessage('İş kuyruğa alındı. Bekleniyor...')
        setError('')
      }
    },
    [jobId, stopConnection, stopPolling]
  )

  const handleSubmit = async (event) => {
    event.preventDefault()

    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setError('Lütfen bir başlık girin.')
      return
    }

    if (!API_KEY) {
      setError('API anahtarı geçersiz. Lütfen .env dosyasını kontrol edin.')
      return
    }

    stopConnection()
    stopPolling()
    setIsSubmitting(true)
    setError('')
    setResultMessage('')
    setStatus('')
    statusRef.current = ''
    setJobDetails(null)

    try {
      const response = await fetch(API_BASE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(API_KEY ? { 'X-Api-Key': API_KEY } : {}),
        },
        body: JSON.stringify({ title: trimmedTitle }),
      })

      const data = await response.json()
      if (!response.ok || !data?.success) {
        throw new Error(data?.message ?? 'İş oluşturulamadı.')
      }

      const createdJobId = data?.data?.jobId
      if (!createdJobId) {
        throw new Error('İş kimliği alınamadı.')
      }

      setJobId(createdJobId)
      setStatus('queued')
      statusRef.current = 'queued'
      setResultMessage('İş kuyruğa alındı. Durum güncelleniyor...')
      setTitle('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İş oluşturulamadı.')
      setJobId('')
    } finally {
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    let isSubscribed = true

    const subscribeToJobUpdates = async () => {
      if (!jobId) {
        stopConnection()
        stopPolling()
        return
      }

      if (!API_KEY) {
        setError('API anahtarı geçersiz. Lütfen .env dosyasını kontrol edin.')
        return
      }

      try {
        const hubUrl = API_KEY ? `${JOBS_HUB_URL}?api_key=${encodeURIComponent(API_KEY)}` : JOBS_HUB_URL

        const connection = new signalR.HubConnectionBuilder()
          .withUrl(hubUrl, { withCredentials: true })
          .withAutomaticReconnect()
          .build()

        connectionRef.current = connection

        connection.on('JobStatusUpdated', (payload) => {
          console.log('SignalR JobStatusUpdated payload:', payload)
          applyJobUpdate(payload)
        })

        connection.onclose((closeError) => {
          if (closeError && isSubscribed) {
            setError('Jobs Hub bağlantısı koptu. Lütfen tekrar deneyin.')
          }
        })

        await connection.start()
        reconnectAttemptsRef.current = 0
        stopPolling()
      } catch (err) {
        if (!isSubscribed) {
          return
        }

        reconnectAttemptsRef.current += 1
        const fallbackError = err instanceof Error ? err.message : 'Jobs Hub bağlantısı kurulamadı.'

        if (reconnectAttemptsRef.current > 1) {
          setError(fallbackError)
        } else {
          setResultMessage('İş kuyruğa alındı. Güncellemeler bekleniyor...')
        }

        if (reconnectAttemptsRef.current <= 3) {
          setTimeout(() => {
            if (isSubscribed) {
              void subscribeToJobUpdates()
            }
          }, 2000)
        } else if (!isPollingRef.current) {
          const startPollingJobStatus = (currentJobId) => {
            if (!currentJobId || isPollingRef.current) {
              return
            }

            isPollingRef.current = true
            setResultMessage('Jobs Hub bağlantısı kurulamadı. Durum HTTP üzerinden kontrol ediliyor...')
            setError('')

            const poll = async () => {
              if (!isSubscribed || !isPollingRef.current) {
                return
              }

              try {
                const response = await fetch(`${API_BASE_URL}/${encodeURIComponent(currentJobId)}`, {
                  headers: {
                    ...(API_KEY ? { 'X-Api-Key': API_KEY } : {}),
                  },
                })

                const responseBody = await response.clone().json().catch(() => null)

                if (!response.ok || (responseBody && responseBody.success === false)) {
                  const message = responseBody?.message ?? 'İş durumu alınamadı.'
                  throw new Error(message)
                }

                const payload = (responseBody?.data ?? responseBody) ?? null
                if (payload) {
                  applyJobUpdate(payload)

                  const payloadStatus = typeof payload.status === 'string' ? payload.status.toLowerCase() : ''
                  if (payloadStatus === 'done' || payloadStatus === 'failed') {
                    stopPolling()
                    return
                  }
                }
              } catch (pollError) {
                if (!isSubscribed) {
                  return
                }

                setError((previousError) => {
                  if (previousError) {
                    return previousError
                  }

                  return pollError instanceof Error ? pollError.message : 'İş durumu alınamadı.' 
                })
              }

              if (isSubscribed && isPollingRef.current) {
                pollTimeoutRef.current = setTimeout(poll, 4000)
              }
            }

            void poll()
          }

          startPollingJobStatus(jobId)
        }
      }
    }

    void subscribeToJobUpdates()

    return () => {
      isSubscribed = false
      const currentConnection = connectionRef.current
      if (currentConnection) {
        currentConnection.off('JobStatusUpdated')
      }
      stopConnection()
      stopPolling()
    }
  }, [applyJobUpdate, jobId, stopConnection, stopPolling])

  return (
    <div className="app">

      <form className="job-form" onSubmit={handleSubmit}>
        <label htmlFor="job-title">Başlık</label>
        <input
          id="job-title"
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Başlık girin"
          disabled={isSubmitting}
        />
        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Gönderiliyor...' : 'Gönder'}
        </button>
      </form>

      {error && <div className="feedback error">{error}</div>}
      {resultMessage && <div className="feedback info">{resultMessage}</div>}

      {jobId && (
        <section className="job-status" aria-live="polite">
          <h2>İş Detayları</h2>
          <dl>
            <div>
              <dt>Job ID</dt>
              <dd>{jobId}</dd>
            </div>
            <div>
              <dt>Durum</dt>
              <dd className={`status status-${status}`}>
                {status ? status.toUpperCase() : 'Bilinmeyen'}
              </dd>
            </div>
            {jobDetails?.title && (
              <div>
                <dt>Başlık</dt>
                <dd>{jobDetails.title}</dd>
              </div>
            )}
            {jobDetails?.createdAt && (
              <div>
                <dt>Oluşturulma</dt>
                <dd>{new Date(jobDetails.createdAt).toLocaleString()}</dd>
              </div>
            )}
          </dl>
        </section>
      )}
    </div>
  )
}

export default App
