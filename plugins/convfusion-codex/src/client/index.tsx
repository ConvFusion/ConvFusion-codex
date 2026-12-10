
import type React from 'react'
import logoUrl from '../../assets/favicon.svg'
import { CONVFUSION_LOCALE_NS, dictionaries, type Translate } from './i18n/index.js'
import { ConvFusionProjectSettings, loadSettingsState } from './settings.js'
import { applyNavIcon, installNavIcon } from './nav-icon.js'
import { COMMUNITY_BUTTON_ORDER, ConvFusionComButton } from './community-panel.js'
import { CommunityView } from './community-view.js'
import {
  COMMUNITY_VIEW_ID,
  COMMUNITY_VIEW_ORDER,
  CONVFUSION_VIEW_SLOT,
  PROGRESS_VIEW_ID,
  PROGRESS_VIEW_ORDER,
  convfusionTabSpecs,
  currentMainSessionId,
  installConvFusionTabs,
  percentText,
} from './convfusion-tab.js'
import {
  ResearchProgressPanel,
  ResearchProgressView,
  readProgressValue,
  shortenPath,
} from './progress-panel.js'

export { loadSettingsState, applyNavIcon, installNavIcon, logoUrl }
export { preferredCategory, preferredSection, preferredSkill } from './settings.js'
export { CommunityTab, DownloadDialog } from './settings.js'
export { AcceptConfirmDialog, TokenDialog } from './settings.js'
export { PriceGuideRow, askingFeeText, PublishDialog as PublishDialogView } from './settings.js'
export { defaultPriceOf, priceOptionsOf, normalizePrice, validatePrice, formatTokenYuan } from './price-guide.js'
export { canDownloadProposal, downloadSideCount } from './settings.js'
export { CategoryFileTreeView } from './settings.js'
export { buildUploadTree, folderState, nodeFilePaths, treeFilePaths } from './upload-tree.js'
export { readProgressValue, shortenPath }
export { COMMUNITY_BUTTON_ORDER, ConvFusionComButton }
export { ResearchProgressPanel }
export { ResearchProgressView }
export { CommunityView }
export { syncCommandLine } from './sync-command.js'
export {
  COMMUNITY_VIEW_ID,
  COMMUNITY_VIEW_ORDER,
  CONVFUSION_VIEW_SLOT,
  PROGRESS_VIEW_ID,
  PROGRESS_VIEW_ORDER,
  convfusionTabSpecs,
  currentMainSessionId,
  installConvFusionTabs,
  percentText,
}


interface ScopeSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value: { customizationFile?: string; customizationDir?: string } | undefined
  writable: boolean
}

interface SettingsScopeLike {
  getSnapshot(): ScopeSnapshot
  subscribe(listener: () => void): () => void
  set(field: string, value: unknown): Promise<boolean>
  unset(field: string): Promise<boolean>
}

interface SlotRegisterOptions {
  name: string
  id?: string
  order?: number
  label?: () => string
  locale?: string
  inject?: () => Record<string, unknown>
  priority?: number
  select?: (owner: unknown) => unknown | null
}

interface SlotsService {
  inject(key: string, fn: () => unknown): unknown
  register(options: SlotRegisterOptions, component: unknown): () => void
}

interface ClientContext {
  slots: SlotsService
  configForms: {
    get(entryId: string): SettingsScopeLike
  }
  locale: {
    register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
    bind(namespace: string): Translate
  }
  effect(callback: () => void | (() => void), label?: string): void
  get(name: string): unknown
  inject(deps: string[], callback: (scope: ClientContext) => void): unknown
  logger?: { warn?(message: unknown): void } | undefined
}

/** 将 sessions 声明为硬依赖，确保插件读取它时提供者已激活。 */
export const inject = ['slots', 'configForms', 'locale', 'sessions']

const SECTION_ORDER = 60

export function apply(ctx: ClientContext): void {
  ctx.effect(
    () => ctx.locale.register(CONVFUSION_LOCALE_NS, dictionaries),
    'convfusion: browser dictionaries',
  )
  const t = ctx.locale.bind(CONVFUSION_LOCALE_NS)
  const scope = ctx.configForms.get('convfusion')

  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'convfusion',
        order: SECTION_ORDER,
        label: () => t('settings.nav'),
        locale: CONVFUSION_LOCALE_NS,
        inject: () => ({ scope }),
      },
      ConvFusionProjectSettings as unknown as React.ComponentType<unknown>,
    ),
  )

  ctx.slots.inject('conversation.session.header.utilities', () =>
    ctx.slots.register(
      {
        name: 'conversation.session.header.utilities',
        id: 'convfusion-community',
        order: COMMUNITY_BUTTON_ORDER,
        locale: CONVFUSION_LOCALE_NS,
      },
      ConvFusionComButton as unknown as React.ComponentType<unknown>,
    ),
  )

  installConvFusionTabs(ctx, { t })

  try {
    installNavIcon(logoUrl)
  } catch {
  }
}
