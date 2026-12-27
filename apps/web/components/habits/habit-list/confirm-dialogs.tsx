'use client'

import { createElement, Fragment, useState, type ReactElement, type ReactNode } from 'react'
import {
  createHabitListConfirmDialogs,
  parentPromptMessage,
  parentPromptRowLabel,
} from '@orbit/shared/hooks'
import { Checkbox } from '@/components/ui/checkbox'
import { PersonalText } from '@/components/ui/personal-text'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'

export const HabitListConfirmDialogs = createHabitListConfirmDialogs<ReactNode, ReactElement>({
  createElement: createElement as Parameters<typeof createHabitListConfirmDialogs<ReactNode, ReactElement>>[0]['createElement'],
  Fragment,
  useState,
  ConfirmSheet: ConfirmSheet as Parameters<typeof createHabitListConfirmDialogs<ReactNode, ReactElement>>[0]['ConfirmSheet'],
  renderAncestorList: ({ sheetPrompt, open, t, onSelectParentAncestor }) => (
    <div className="flex flex-col gap-2">
      {sheetPrompt.ancestors.map(({ habit, mode }, index) => (
        <div key={habit.id} className="flex min-w-0 items-start gap-2">
          <Checkbox
            disabled={!open}
            checked={index < sheetPrompt.selectedCount}
            onChange={(checked) => onSelectParentAncestor(index, checked)}
            label={parentPromptMessage(t, mode, habit.isBadHabit, habit.title)}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1 py-2">
            <PersonalText unclamped size="sm" tone="fg1">{habit.title}</PersonalText>
            <span className="text-sm text-[var(--fg-2)]">{parentPromptRowLabel(t, mode, habit.isBadHabit)}</span>
          </div>
        </div>
      ))}
    </div>
  ),
})
