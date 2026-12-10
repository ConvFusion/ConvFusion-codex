
import { CommunityTab, fetchSettingsSend, type SessionBridge } from './settings.js'
import type { Translate } from './i18n/index.js'

interface ViewProps {
  t: Translate
  sessionId?: string | undefined
  inputActions?: { setDraft(text: string): void } | undefined
  useInput?: ((selector: (state: { draft?: string }) => boolean) => boolean) | undefined
}

const pickDraftEmpty = (state: { draft?: string }): boolean => (state?.draft ?? '').trim() === ''

const noInputHook = (_selector: (state: { draft?: string }) => boolean): boolean => true

export function CommunityView({ t, sessionId, inputActions, useInput }: ViewProps): JSX.Element {
  const readDraftEmpty = useInput ?? noInputHook
  const draftEmpty = readDraftEmpty(pickDraftEmpty)
  const session: SessionBridge | undefined = sessionId
    ? {
        sessionId,
        ...(inputActions ? { setDraft: (text: string) => inputActions.setDraft(text) } : {}),
        draftEmpty,
      }
    : undefined
  return (
    <div
      data-convfusion-community-view="1"
      style={{
        flex: '1 1 auto',
        minHeight: 0,
        overflowY: 'auto',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        color: 'var(--dsw-alias-label-primary, #0f1115)',
      }}
    >
      <div
        style={{
          boxSizing: 'border-box',
          width: '100%',
          maxWidth: '880px',
          margin: '0 auto',
          padding: '16px 24px 28px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <CommunityTab send={fetchSettingsSend} initial={null} t={t} session={session} />
        </div>
      </div>
    </div>
  )
}
