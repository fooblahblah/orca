import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { botLarkCalls } from '@/lib/bot-lark-calls'
import { larkMembersOf, type Bot, type BotLarkApp } from '../../../../../shared/bot-types'
import type { ConnectorLarkAppStatus } from '../../../../../shared/connector-bot-lark-contract'
import { CONNECTOR_CLIENT_LIMITS } from '../../../../../shared/connectors/connector-cloud-contract'
import type { BotWhoCanAskService } from '../BotWhoCanAskList'

export function useLarkWhoCanAsk(args: {
  bot: Bot
  app: BotLarkApp
  live: ConnectorLarkAppStatus | null | undefined
  service: string
  place: string
}): BotWhoCanAskService {
  const { bot, app, live, service, place } = args
  const t = useTranslate()
  return useMemo((): BotWhoCanAskService => {
    const ownerId = live?.ownerOpenId ?? app.ownerOpenId ?? null
    const ownerName = live?.ownerName ?? app.ownerName ?? null
    const listedGroupNames = larkMembersOf(bot.members, app.appId)
      .filter((member) => member.kind === 'group')
      .map((member) => member.name || member.id)
    return {
      listed: (members) => larkMembersOf(members, app.appId),
      stamp: { source: 'lark', workspaceId: app.appId },
      max: CONNECTOR_CLIENT_LIMITS.maxBotWorkspaceMembers,
      search: async (query) => {
        const res = await botLarkCalls(bot.hostId).people({ appId: app.appId, query })
        if (!res.ok) {
          return res
        }
        const groups = (res.value.groups ?? []).map((g) => ({
          id: g.chatId,
          name: g.name || g.chatId,
          group: true as const
        }))
        const members = res.value.people.map((person) => ({
          id: person.openId,
          name: person.name || person.openId
        }))
        return {
          ok: true,
          value: { members: [...groups, ...members], complete: res.value.complete ?? true }
        }
      },
      errorMessage: () =>
        t(
          'bots.lark.whoCanAsk.loadFailedWithGroups',
          'Could not load people or groups from {{service}}. Try again.',
          { service }
        ),
      searchPlaceholder: t(
        'bots.lark.whoCanAsk.searchInWithGroups',
        'Search groups or people in {{org}}',
        { org: place }
      ),
      groupsHeading: t('bots.lark.whoCanAsk.groupsHeading', '{{service}} groups', { service }),
      peopleHeading: t('bots.lark.whoCanAsk.peopleIn', 'People in {{org}}', { org: place }),
      addLabel: t('bots.lark.whoCanAsk.addPeopleOrGroups', 'Add people or groups'),
      noMatch: (query) => ({
        title: t(
          'bots.lark.whoCanAsk.noMatchWithGroups',
          'No group or person matching “{{query}}”',
          { query }
        ),
        detail: t(
          'bots.lark.whoCanAsk.noMatchWithGroupsDetail',
          'Groups {{name}} is in and people it has seen in {{org}} appear here.',
          { name: bot.name, org: place }
        )
      }),
      ownerId,
      ownerName,
      kind: 'lark',
      connector: service,
      workspace: place,
      outsiders:
        listedGroupNames.length > 0
          ? t(
              'bots.lark.whoCanAsk.outsidersWithGroups',
              'Everyone else in {{org}} outside {{groups}} is told that only the owner or invited people can ask.',
              { org: place, groups: listedGroupNames.join(', ') }
            )
          : t(
              'bots.lark.whoCanAsk.outsiders',
              'Everyone else in {{org}} is told that only the owner or invited people can ask.',
              { org: place }
            ),
      notYet: t('bots.lark.whoCanAsk.notYet', 'Reconnect {{service}} to add people from {{org}}.', {
        service,
        org: place
      }),
      accessRequests: null
    }
  }, [
    app.appId,
    app.ownerName,
    app.ownerOpenId,
    bot.hostId,
    bot.members,
    bot.name,
    live,
    place,
    service,
    t
  ])
}
