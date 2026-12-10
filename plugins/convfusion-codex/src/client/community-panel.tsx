
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ConvFusionMark } from './icon.js'
import { CommunityTab, fetchSettingsSend } from './settings.js'
import type { Translate } from './i18n/index.js'

// 「…」属于 session-log-export，默认 order 为 0。社区入口紧邻其左。
export const COMMUNITY_BUTTON_ORDER = -1

interface ButtonProps {
  sessionId?: string
  t: Translate
}

export function ConvFusionComButton({ t }: ButtonProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState(false)
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  const place = useCallback((): void => {
    const rect = anchorRef.current?.getBoundingClientRect()
    if (!rect) return
    setPos({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) })
  }, [])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, place])

  useEffect(() => {
    if (!open) return undefined
    const onMove = (): void => place()
    const onDown = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (!target) return
      if (anchorRef.current?.contains(target) === true) return
      if (panelRef.current?.contains(target) === true) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, place])

  const entryLabel = t('community.entry.label')
  const title = t('community.button.title')

  return (
    <span
      ref={anchorRef}
      style={{ display: 'inline-flex', alignItems: 'center' }}
      data-convfusion-community-button="1"
    >
      <button
        type="button"
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={title}
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '5px',
          height: '24px',
          border: 'none',
          borderRadius: '6px',
          background: open || hover ? 'var(--dsw-alias-interactive-bg-hover, rgba(15,17,21,0.06))' : 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          padding: '0 6px',
          font: 'inherit',
          lineHeight: 1,
        }}
      >
        <ConvFusionMark size={14} />
        <span style={{ fontSize: '12px', letterSpacing: '0.01em' }}>{entryLabel}</span>
      </button>

      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={entryLabel}
          data-convfusion-community-panel="1"
          style={{
            position: 'fixed',
            top: pos?.top ?? 0,
            right: pos?.right ?? 12,
            visibility: pos ? 'visible' : 'hidden',
            zIndex: 2147483000,
            display: 'flex',
            flexDirection: 'column',
            width: 'min(720px, calc(100vw - 24px))',
            maxHeight: '78vh',
            background: 'var(--dsw-alias-bg-layer-2, #ffffff)',
            color: 'var(--dsw-alias-label-primary, #0f1115)',
            border: '1px solid var(--dsw-alias-border-l2, rgba(15,17,21,0.10))',
            borderRadius: '10px',
            boxShadow: '0 8px 24px rgba(15,17,21,0.12), 0 2px 6px rgba(15,17,21,0.06)',
            fontSize: '12.5px',
            lineHeight: 1.6,
            textAlign: 'left',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 14px',
              borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(15,17,21,0.08))',
              flex: '0 0 auto',
            }}
          >
            <ConvFusionMark size={16} />
            <strong>{entryLabel}</strong>
            <span style={{ marginLeft: 'auto', display: 'inline-flex' }}>
              <button
                type="button"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: '0 4px',
                  borderRadius: '4px',
                  font: 'inherit',
                  lineHeight: 1,
                }}
                aria-label={t('community.action.close')}
                title={t('community.action.close')}
                onClick={() => setOpen(false)}
              >
                ✕
              </button>
            </span>
          </div>

          <div style={{ padding: '12px 14px 14px', overflowY: 'auto', flex: '1 1 auto' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <CommunityTab send={fetchSettingsSend} initial={null} t={t} />
            </div>
          </div>
        </div>
      ) : null}
    </span>
  )
}
