import { t } from '../i18n'
import type { SkillTarget } from '../types'

export const SKILL_LABEL: Record<SkillTarget, string> = {
  claude: 'Claude Code',
  get agents() { return t('agent.agents') },
}
