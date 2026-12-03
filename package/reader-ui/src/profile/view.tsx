/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways } from '@rinn7e/tea-cup-prelude'
import { IconDice5, IconRefresh, IconSettings } from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type Dispatcher } from 'tea-cup-fp'

import { TooltipTrigger, tip } from '../tooltip/view'
import {
  NAME_MAX_LENGTH,
  PICTURE_SIZE,
  type ProfileModel,
  ProfileModelEq,
  type ProfileMsg,
  type ProfileState,
  ProfileStateEq,
  displayName,
  pictureOf,
} from './profile'

const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-xs'

// The picture of a profile: a mirrored grid of cells in one hue, drawn from
// its seed
export const profilePictureView = ({
  seed,
  size,
}: {
  seed: number
  size: string
}) => {
  const picture = pictureOf(seed)
  // One cell of room around the grid
  const box = PICTURE_SIZE + 2
  return (
    <svg
      viewBox={`0 0 ${box} ${box}`}
      width={size}
      height={size}
      aria-hidden='true'
      className='shrink-0 rounded-[22%]'
      shapeRendering='crispEdges'
    >
      <rect width={box} height={box} fill={`hsl(${picture.hue} 70% 92%)`} />
      {picture.cells.flatMap((row, y) =>
        row.map((filled, x) =>
          filled ? (
            <rect
              key={`${x}-${y}`}
              x={x + 1}
              y={y + 1}
              width={1}
              height={1}
              fill={`hsl(${picture.hue} 60% 45%)`}
            />
          ) : null,
        ),
      )}
    </svg>
  )
}

// The picture and the name of this reader, each with a button for a new
// random one
export const profileContentView = ({
  model,
  dispatch,
  appName,
  hint,
}: {
  model: ProfileModel
  dispatch: Dispatcher<ProfileMsg>
  // Shown when no name is typed
  appName: string
  // Where the name shows in this app
  hint: string
}) => (
  <div className='flex items-start gap-4'>
    <div className='flex flex-col items-center gap-2'>
      {profilePictureView({ seed: model.seed, size: '4.5rem' })}
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'NewPicture' })}
        className={BUTTON}
      >
        <IconRefresh size='0.875rem' />
        New picture
      </button>
    </div>
    <div className='flex min-w-0 flex-1 flex-col gap-2'>
      <label htmlFor='profile-name' className='text-xs font-medium'>
        Name
      </label>
      <div className='flex gap-1.5'>
        <input
          id='profile-name'
          type='text'
          autoComplete='off'
          maxLength={NAME_MAX_LENGTH}
          placeholder={appName}
          value={model.name}
          onChange={(event) =>
            dispatch({ _tag: 'SetName', name: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 text-sm outline-none'
        />
        <button
          type='button'
          aria-label='A new random name'
          title='A new random name'
          onClick={() => dispatch({ _tag: 'NewName' })}
          className={BUTTON}
        >
          <IconDice5 size='0.875rem' />
        </button>
      </div>
      <p className='text-theme-text-muted text-xs'>{hint}</p>
    </div>
  </div>
)

// The profile in the settings, as a memo component: typing its name redraws
// it alone
export interface ProfileContentProps {
  profile: ProfileModel
  appName: string
  hint: string
  dispatch: Dispatcher<ProfileMsg>
}

export const ProfileContentPropsEq: EqClass.Eq<ProfileContentProps> =
  EqClass.struct<ProfileContentProps>({
    profile: ProfileModelEq,
    appName: S.Eq,
    hint: S.Eq,
    dispatch: EqAlways,
  })

const ProfileContentView = ({
  profile,
  appName,
  hint,
  dispatch,
}: ProfileContentProps) =>
  profileContentView({ model: profile, dispatch, appName, hint })

export const ProfileContentMemo = memo(
  ProfileContentView,
  ProfileContentPropsEq.equals,
)

// What the settings button of the top bar shows (`profileSettingsButtonView`)
export interface SettingsButton {
  // None without a sync account
  profile: ProfileState
  appName: string
  // What the settings hold, the text of the tooltip of the button
  title: string
  // Whether the settings are open
  open: boolean
}

export const SettingsButtonEq: EqClass.Eq<SettingsButton> =
  EqClass.struct<SettingsButton>({
    profile: ProfileStateEq,
    appName: S.Eq,
    title: S.Eq,
    open: B.Eq,
  })

// The button at the right end of the top bar, which opens the settings on
// the profile, their first tab: "Settings" with no sync account (and so no
// profile), then the picture and name of the profile. A phone shows the
// icon or the picture alone
export const profileSettingsButtonView = ({
  model,
  appName,
  title,
  open,
  onClick,
}: {
  model: ProfileState
  appName: string
  // What the settings hold, the text of the tooltip of the button
  title: string
  // Whether the settings are open
  open: boolean
  onClick: () => void
}) => (
  <TooltipTrigger id='bar:settings' content={tip('Settings', title)}>
    <button
      type='button'
      aria-label={
        model === null
          ? 'Settings'
          : `Settings of ${displayName(model, appName)}`
      }
      onClick={onClick}
      className={clsx(
        'flex h-8 max-w-48 items-center gap-2 rounded-md pr-2 pl-1',
        open ? 'bg-theme-hover' : 'hover:bg-theme-hover',
      )}
    >
      {model === null ? (
        <IconSettings size='1rem' className='mx-1 shrink-0' />
      ) : (
        profilePictureView({ seed: model.seed, size: '1.5rem' })
      )}
      <span className='hidden truncate text-xs font-medium sm:inline'>
        {model === null ? 'Settings' : displayName(model, appName)}
      </span>
    </button>
  </TooltipTrigger>
)
