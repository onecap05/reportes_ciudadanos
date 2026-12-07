import { useEffect, useState, type ReactNode } from 'react'
import { Mic, Square } from 'lucide-react'
import { Button, ErrorMessage } from '../../components/ui'
import { reportLimits } from './reportWizardValidation'
import { createReportSpeech, speechConstructor, type DictationField, type SpeechState } from './reportSpeech'

function browserSpeech() {
  return speechConstructor(typeof window === 'undefined' ? undefined : window)
}

export function useReportDictation(write: (field: DictationField, value: string) => void) {
  const [state, setState] = useState<SpeechState>()
  const [speech] = useState(() => createReportSpeech(browserSpeech, setState, write))

  useEffect(() => {
    function onVisibility() {
      if (document.hidden) speech.cancel(true)
    }
    function onPageHide() { speech.cancel(true) }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      speech.dispose()
    }
  }, [speech])

  return { supported: Boolean(browserSpeech()), state, ...speech }
}

export type ReportDictation = ReturnType<typeof useReportDictation>

export function VoiceDictationNotice({ supported }: { supported: boolean }) {
  return <p id="report-dictation-notice" className="report-dictation-notice">
    {supported
      ? 'El servicio de voz del navegador puede procesar el audio fuera de tu dispositivo. Revisa el texto antes de enviarlo.'
      : 'El navegador no admite dictado por voz. Puedes escribir el título y la descripción.'}
  </p>
}

export function VoiceDictationField({ field, value, dictation, children }: {
  field: DictationField; value: string; dictation?: ReportDictation; children: ReactNode
}) {
  if (!dictation?.supported) return <>{children}</>
  const state = dictation.state
  const own = state?.field === field ? state : undefined
  const running = state?.phase === 'starting' || state?.phase === 'listening' || state?.phase === 'stopping'
  const active = Boolean(running && own)
  const fieldName = field === 'title' ? 'título' : 'descripción'
  return <div className="report-dictation-field">
    {children}
    <Button className="report-dictation-button" variant="secondary" icon={active ? Square : Mic}
      aria-label={active ? `Detener dictado de ${fieldName}` : `Dictar ${fieldName}`}
      aria-describedby="report-dictation-notice"
      disabled={(running && !own) || own?.phase === 'stopping'}
      data-active={active}
      onClick={() => active ? dictation.stop() : dictation.start(field, value, reportLimits[field])}>
      {active ? 'Detener dictado' : 'Dictar'}
    </Button>
    {own && <div className="report-dictation-feedback">
      {own.phase === 'error' ? <ErrorMessage error={own.message} /> : <p className="report-dictation-status" role="status">
        {own.phase === 'listening' && <span className="report-dictation-indicator" aria-hidden="true" />}
        {own.message}
      </p>}
      {own.interim && <p className="report-dictation-interim"><strong>Texto provisional</strong> {own.interim}</p>}
    </div>}
  </div>
}
